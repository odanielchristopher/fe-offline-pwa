import type { Command, FailureKind } from '../../commands/command';
import type { CommandQueue } from '../../commands/command-queue';
import type { ConnectivityMonitor } from '../../connectivity/connectivity-monitor';
import { ListenerSet } from '../../shared/listener-set';
import type { CommandRegistry } from '../command-registry';
import type { EngineInspection } from '../inspection';

import {
  EligibilityEvaluator,
  type DispatchGate,
} from './eligibility-evaluator';
import { RetryPolicy, type RetryOptions } from './retry-policy';
import type { SyncPauseSource } from './sync-pause-source';
import { SyncReportBuilder, type SyncReport } from './sync-report';
import { SyncScheduler } from './sync-scheduler';
import type { SyncDispatch, SyncTransport } from './sync-transport';
import {
  TransportDispatcher,
  type DispatchOutcome,
} from './transport-dispatcher';

/** Synchronization settings. FIFO is the default ordering. */
export type SyncOptions = {
  mode?: 'automatic' | 'manual';
  order?: 'fifo' | 'lanes';
  reconnect?: boolean;
  intervalMs?: number;
  retry?: RetryOptions;
  transport?: SyncTransport;
  /** Pauses new dispatches while preserving real connectivity. */
  pause?: SyncPauseSource;
};

/** Readiness information shared by the scheduler and the interface. */
export type SyncSnapshot = Readonly<{
  isSyncing: boolean;
  readyCount: number;
  nextAttemptAt: number | null;
  /** Online, not paused and started: a ready head would be sent now. */
  canDispatch: boolean;
}>;

/** Context for a consumer's decision about a terminal command. */
export type TerminalFailure = Readonly<{
  command: Command;
  kind: FailureKind;
  error: unknown;
  awaited: boolean;
}>;

export type SyncLifecycle = {
  restore: () => Promise<void>;
  /** False while the engine has no owner or is changing owners. */
  isActive: () => boolean;
  run: <T>(operation: () => Promise<T>) => Promise<T>;
  isAwaited: (id: string) => boolean;
  missing: (id: string) => void;
  /** Expires due commands; reports which ones and the next deadline. */
  expire: () => Promise<{
    expired: readonly string[];
    nextDeadline: number | null;
  }>;
  /** Delivers the report of a pass that finished. */
  passCompleted: (report: SyncReport) => void;
  dispatched: (command: Command, attempt: number) => void;
  completed: (command: Command, result: unknown) => void;
  failed: (command: Command, error: unknown) => void;
  deferred: (command: Command, error: unknown) => void;
  syncError: (error: unknown) => void;
};

type Dependencies = {
  queue: CommandQueue;
  registry: CommandRegistry;
  connectivity: ConnectivityMonitor;
  lifecycle: SyncLifecycle;
  sync?: SyncOptions;
  classifyError?: (error: unknown, command: Command) => FailureKind;
  isNetworkError?: (error: unknown) => boolean;
  onTerminalFailure?: (failure: TerminalFailure) => 'retain' | 'remove';
};

/**
 * Runs synchronization passes: select ready heads, dispatch, settle.
 *
 * @remarks
 * Orchestrates {@link EligibilityEvaluator}, {@link TransportDispatcher},
 * {@link RetryPolicy} and {@link SyncScheduler}. The facade owns callers and
 * events and receives every transition through the lifecycle callbacks.
 */
export class SyncEngine {
  private readonly deps: Dependencies;
  private readonly mode: 'automatic' | 'manual';
  private readonly dispatcher: TransportDispatcher;
  private readonly retry: RetryPolicy;
  private readonly scheduler: SyncScheduler;
  private readonly eligibility: EligibilityEvaluator;
  private readonly listeners = new ListenerSet();
  private snapshot: SyncSnapshot = {
    isSyncing: false,
    readyCount: 0,
    nextAttemptAt: null,
    canDispatch: false,
  };
  private active?: Promise<SyncReport>;
  private report?: SyncReportBuilder;
  private target?: string;
  private requested = false;
  private started = false;
  private disposed = false;

  constructor(deps: Dependencies) {
    this.deps = deps;
    const sync = deps.sync ?? {};
    this.mode = sync.mode ?? 'automatic';
    this.dispatcher = new TransportDispatcher(sync.transport);
    this.retry = new RetryPolicy({
      connectivity: deps.connectivity,
      retry: sync.retry,
      classifyError: deps.classifyError,
      isNetworkError: deps.isNetworkError,
    });
    this.scheduler = new SyncScheduler({
      queue: deps.queue,
      connectivity: deps.connectivity,
      pause: sync.pause,
      mode: this.mode,
      reconnect: sync.reconnect,
      intervalMs: sync.intervalMs,
    });
    this.eligibility = new EligibilityEvaluator(deps.registry, sync.order);
  }

  start(): void {
    if (this.started || this.disposed) {
      return;
    }
    this.started = true;
    this.scheduler.start({
      refresh: () => this.refresh(),
      trigger: () => this.triggerAutomatic(),
      expire: () => this.checkExpiry(),
    });
    this.refresh();
    this.checkExpiry();
    this.triggerAutomatic();
  }

  /**
   * Expires due commands outside a pass and schedules the next deadline.
   *
   * @remarks
   * Does not wait: call it from inside the engine's operation queue too.
   */
  checkExpiry(): void {
    if (!this.started || this.disposed) return;
    void this.deps.lifecycle
      .expire()
      .then(({ expired, nextDeadline }) => {
        if (this.disposed) return;
        this.scheduler.scheduleExpiry(nextDeadline);
        // A discarded head may free the commands behind it.
        if (expired.length) this.triggerAutomatic();
      })
      .catch(this.deps.lifecycle.syncError);
  }

  getSnapshot = (): SyncSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) =>
    this.listeners.add(listener);

  triggerAutomatic(): void {
    if (this.mode === 'automatic') {
      this.trigger();
    }
  }

  trigger(target?: string): void {
    if (this.started && !this.disposed && this.snapshot.readyCount > 0) {
      void this.requestSync(target).catch(this.deps.lifecycle.syncError);
    }
  }

  /**
   * Runs a pass, or joins the current one.
   *
   * @remarks
   * With a target, only that command is sent, and only if it is a ready head.
   * A request without a target widens a running targeted pass to the queue.
   * Every request joined to a pass resolves with the same report.
   */
  requestSync(target?: string): Promise<SyncReport> {
    if (this.disposed) {
      const now = Date.now();
      return Promise.resolve(new SyncReportBuilder(now).build(now));
    }
    if (this.active) {
      if (target === undefined) {
        this.target = undefined;
      } else if (this.target !== undefined) {
        this.target = target;
      }
      this.requested = true;
      return this.active;
    }
    this.target = target;
    this.active = Promise.resolve().then(async () => {
      const report = new SyncReportBuilder(Date.now());
      this.report = report;
      try {
        await this.deps.lifecycle.restore();
        const { expired, nextDeadline } = await this.deps.lifecycle.expire();
        report.expired(expired);
        if (!this.disposed) this.scheduler.scheduleExpiry(nextDeadline);
        do {
          this.requested = false;
          await this.drain();
        } while (this.requested && !this.disposed);
      } finally {
        this.active = undefined;
        this.report = undefined;
        this.target = undefined;
        this.refresh();
      }
      const built = report.build(Date.now());
      this.deps.lifecycle.passCompleted(built);
      return built;
    });
    this.refresh();
    return this.active;
  }

  /** Resolves when no pass is running. A new pass may start afterwards. */
  async idle(): Promise<void> {
    while (this.active) {
      await this.active.catch(() => undefined);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.scheduler.dispose();
    this.refresh();
  }

  inspect(): EngineInspection {
    const { commands, lanes } = this.eligibility.inspect(this.input());
    return {
      order: this.eligibility.order,
      mode: this.mode,
      connectivity: this.deps.connectivity.getStatus(),
      paused: this.isPaused(),
      isSyncing: this.snapshot.isSyncing,
      commands,
      lanes,
    };
  }

  subscribeInspection(listener: () => void): () => void {
    const stopSync = this.subscribe(listener);
    const stopInputs = this.scheduler.observeInputs(listener);
    return () => {
      stopSync();
      stopInputs();
    };
  }

  private isPaused(): boolean {
    return this.deps.sync?.pause?.getSnapshot() ?? false;
  }

  private gate(): DispatchGate | undefined {
    if (!this.deps.connectivity.isOnline()) return { state: 'offline' };
    if (this.isPaused()) return { state: 'paused' };
    if (!this.started || this.disposed || !this.deps.lifecycle.isActive()) {
      return { state: 'inactive' };
    }
  }

  private input() {
    return {
      queue: this.deps.queue.getSnapshot(),
      gate: this.gate(),
      now: Date.now(),
    };
  }

  /** Recomputes readiness after an input the scheduler does not observe changed. */
  refresh(): void {
    const input = this.input();
    const { ready, nextAttemptAt } = this.eligibility.readyHeads(input);
    const next: SyncSnapshot = {
      readyCount: ready.length,
      nextAttemptAt,
      isSyncing: this.active !== undefined,
      canDispatch: input.gate === undefined,
    };
    const previous = this.snapshot;
    if (
      previous.readyCount !== next.readyCount ||
      previous.nextAttemptAt !== next.nextAttemptAt ||
      previous.isSyncing !== next.isSyncing ||
      previous.canDispatch !== next.canDispatch
    ) {
      this.snapshot = next;
      this.listeners.notify();
    }
    this.scheduler.scheduleWakeup(nextAttemptAt);
  }

  private async drain(): Promise<void> {
    while (!this.gate()) {
      const items = await this.deps.lifecycle.run(() => this.prepareDispatch());
      if (items.length === 0) {
        return;
      }
      for (const { command } of items) {
        this.deps.lifecycle.dispatched(command, command.attempts + 1);
      }
      try {
        const outcomes = await this.dispatcher.send(items);
        await this.deps.lifecycle.run(async () => {
          for (const [index, item] of items.entries()) {
            // A command cleared while it was being sent is abandoned.
            if (!this.deps.queue.get(item.command.id)) {
              this.deps.lifecycle.missing(item.command.id);
              continue;
            }
            await this.settle(item.command, outcomes[index]);
          }
        });
      } finally {
        this.deps.queue.setSendingIds([]);
      }
    }
  }

  private async prepareDispatch(): Promise<SyncDispatch[]> {
    const { queue, registry, lifecycle } = this.deps;
    const refreshed = new Set<string>();
    while (true) {
      const target = this.target;
      const candidates = this.eligibility
        .readyHeads(this.input())
        .ready.filter(
          (command) => target === undefined || command.id === target,
        )
        .slice(0, target === undefined ? this.dispatcher.limit : 1);
      const unread = candidates.filter(({ id }) => !refreshed.has(id));
      if (unread.length === 0) {
        const items = candidates.flatMap((command) => {
          const definition = registry.get(command.type);
          return definition ? [{ command, execute: definition.execute }] : [];
        });
        queue.setSendingIds(items.map(({ command }) => command.id));
        return items;
      }
      for (const { id } of unread) {
        if (!(await queue.refresh(id))) {
          lifecycle.missing(id);
        }
        refreshed.add(id);
      }
    }
  }

  private async settle(
    command: Command,
    outcome: DispatchOutcome,
  ): Promise<void> {
    const { queue, lifecycle, onTerminalFailure } = this.deps;
    if (outcome.status === 'success') {
      await queue.remove(command.id);
      this.report?.completed(command.id);
      lifecycle.completed(command, outcome.result);
      return;
    }

    const { error } = outcome;
    const kind = outcome.kind ?? this.retry.classify(error, command);
    const { attempts, retryAttempts, lastError, nextAttemptAt } =
      this.retry.decide(command, error, kind, Date.now());
    const attempted = { ...command, attempts, retryAttempts, lastError };
    if (nextAttemptAt !== undefined) {
      await queue.update(command.id, {
        attempts,
        retryAttempts,
        lastError,
        nextAttemptAt,
      });
      this.report?.retryScheduled(command.id);
      lifecycle.deferred({ ...attempted, nextAttemptAt }, error);
      return;
    }

    const failed: Command = {
      ...attempted,
      status: 'failed',
      nextAttemptAt: undefined,
    };
    if (
      onTerminalFailure?.({
        command: failed,
        kind,
        error,
        awaited: lifecycle.isAwaited(command.id),
      }) === 'remove'
    ) {
      await queue.remove(command.id);
    } else {
      await queue.update(command.id, {
        status: 'failed',
        attempts,
        retryAttempts,
        lastError,
        nextAttemptAt: undefined,
      });
    }
    this.report?.failed(command.id, kind);
    lifecycle.failed(failed, error);
  }
}
