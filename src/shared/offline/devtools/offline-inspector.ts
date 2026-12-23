import type { StoredCommands } from '../commands/command-queue';
import type { EngineEvent } from '../engine/engine-events';
import type { EngineInspection } from '../engine/inspection';
import type { OfflineEngine } from '../engine/offline-engine';
import { ListenerSet } from '../shared/listener-set';
import { timerDelay } from '../shared/timers';
import type { StorageDurability } from '../storage/offline-storage';

import { InspectionHistory, type InspectionEvent } from './inspection-history';
import type { SyncPause } from './sync-pause';
import { WarningEvaluator, type InspectionWarning } from './warning-evaluator';

/** Inspector configuration for one command engine. */
export type OfflineInspectorOptions = {
  /** The pause given to the engine's `sync.pause`, to control it from the panel. */
  pause?: SyncPause;
  /** Age after which a queued command produces a warning. Defaults to 24 hours. */
  staleAfterMs?: number;
  minimumDurability?: StorageDurability;
};

/** Stable external-store snapshot for inspector consumers. */
export type InspectorSnapshot = Readonly<{
  engine: EngineInspection;
  history: readonly InspectionEvent[];
  warnings: readonly InspectionWarning[];
  canPause: boolean;
}>;

const HISTORY_ACTIONS: Partial<
  Record<EngineEvent['type'], InspectionEvent['action']>
> = {
  completed: 'completed',
  retryScheduled: 'retry-scheduled',
  failed: 'failed',
  reopened: 'reopened',
  migrated: 'migrated',
  retired: 'retired',
  expired: 'expired',
  discarded: 'discarded',
};

/**
 * Facade over the diagnostics of one engine.
 *
 * @remarks
 * Combines the engine's inspection, the {@link InspectionHistory} fed by
 * emitted events and the {@link WarningEvaluator}. It recomputes no
 * scheduling rule of its own.
 */
export class OfflineInspector {
  private readonly engine: OfflineEngine;
  private readonly pause?: SyncPause;
  private readonly warnings: WarningEvaluator;
  private readonly history: InspectionHistory;
  private readonly listeners = new ListenerSet();
  private snapshot: InspectorSnapshot;
  private stops: (() => void)[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private scheduled = false;
  private disposed = false;

  constructor(engine: OfflineEngine, options: OfflineInspectorOptions = {}) {
    this.engine = engine;
    this.pause = options.pause;
    this.warnings = new WarningEvaluator({
      staleAfterMs: options.staleAfterMs ?? 86_400_000,
      minimumDurability: options.minimumDurability,
    });
    const inspection = engine.inspect();
    this.history = new InspectionHistory(inspection.order);
    this.snapshot = {
      engine: inspection,
      history: this.history.list(),
      warnings: [],
      canPause: options.pause !== undefined,
    };
  }

  /** Starts observing. Call before restoring the engine to observe boot activity. */
  start(): void {
    if (this.disposed || this.stops.length) return;
    this.stops = [
      this.engine.queue.subscribe((event) => {
        if (event.type === 'enqueued') {
          this.history.record('enqueued', event.command, Date.now());
          this.scheduleRefresh();
        }
      }),
      this.engine.subscribe((event) => this.observe(event)),
      this.engine.subscribeInspection(() => this.scheduleRefresh()),
    ];
    this.refresh();
  }

  /** Returns the current snapshot with stable identity between updates. */
  getSnapshot = (): InspectorSnapshot => this.snapshot;

  /** Observes snapshots until the returned function is called or inspection ends. */
  subscribe = (listener: () => void): (() => void) => {
    if (this.disposed) return () => undefined;
    return this.listeners.add(listener);
  };

  /** Reads the current records from storage on demand. */
  readStorage(): Promise<StoredCommands> {
    return this.engine.inspectStorage();
  }

  /**
   * Reopens a terminal command and sends it.
   *
   * @remarks
   * In manual mode only this command is sent; the rest of its lane waits for
   * the next explicit sync.
   */
  /** Whether the engine accepts a retry of this command. */
  canRetry(id: string): boolean {
    return this.engine.canRetry(id);
  }

  async retry(id: string): Promise<void> {
    if (this.engine.queue.get(id)?.status !== 'failed') return;
    await this.engine.retry(id);
    if (this.engine.syncMode === 'manual') {
      await this.engine.sync({ target: id });
    }
  }

  /** Runs a synchronization pass, the same as the application's own sync. */
  async sync(): Promise<void> {
    await this.engine.sync();
  }

  /** Delegates durable removal to the engine, including its in-flight guard. */
  discard(id: string): Promise<void> {
    return this.engine.discard(id);
  }

  /** Pauses or resumes new dispatches, when a pause was configured. */
  setPaused(paused: boolean): void {
    this.pause?.setPaused(paused);
  }

  /** Stops collection and releases subscriptions and the warning timer. */
  dispose(): void {
    this.disposed = true;
    this.stops.forEach((stop) => stop());
    this.stops = [];
    this.listeners.clear();
    clearTimeout(this.timer);
  }

  private observe(event: EngineEvent): void {
    if (event.type === 'dispatched') {
      this.history.record(
        'dispatched',
        event.command,
        Date.now(),
        event.attempt,
      );
    } else if (event.type === 'completed') {
      this.history.record(
        'completed',
        event.command,
        Date.now(),
        event.command.attempts + 1,
      );
    } else {
      const action = HISTORY_ACTIONS[event.type];
      if (!action || !('command' in event)) return;
      this.history.record(action, event.command, Date.now());
    }
    this.scheduleRefresh();
  }

  private scheduleRefresh(): void {
    if (this.scheduled || this.disposed) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      if (!this.disposed) this.refresh();
    });
  }

  private refresh(): void {
    const engine = this.engine.inspect();
    const now = Date.now();
    const { warnings, nextCheckAt } = this.warnings.evaluate(
      engine,
      this.engine.queue.getDurability(),
      now,
    );
    clearTimeout(this.timer);
    if (nextCheckAt !== null) {
      this.timer = setTimeout(
        () => this.refresh(),
        timerDelay(nextCheckAt - now),
      );
    }
    this.snapshot = {
      engine,
      warnings,
      history: this.history.list(),
      canPause: this.snapshot.canPause,
    };
    this.listeners.notify();
  }
}
