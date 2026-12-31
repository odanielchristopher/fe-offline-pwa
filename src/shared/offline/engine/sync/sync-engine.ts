import type { Command, FailureKind } from '../../commands/command';
import type { CommandQueue } from '../../commands/command-queue';
import type { ConnectivityMonitor } from '../../connectivity/connectivity-monitor';
import type { CommandRegistry } from '../command-registry';
import type { IdResolver } from '../identity/id-resolver';
import type { MissingServerIds } from '../identity/missing-server-ids';
import type { ServerIdAssigner } from '../identity/server-id-assigner';
import type { ServerIds } from '../identity/server-ids';
import type { EngineInspection } from '../inspection';

import { CommandSettler } from './command-settler';
import { EligibilityEvaluator } from './eligibility-evaluator';
import { RetryPolicy } from './retry-policy';
import { SyncReadiness } from './sync-readiness';
import { SyncReportBuilder, type SyncReport } from './sync-report';
import { SyncScheduler } from './sync-scheduler';
import type { SyncDispatch } from './sync-transport';
import type {
  SyncLifecycle,
  SyncOptions,
  SyncSnapshot,
  TerminalFailure,
} from './sync-types';
import {
  TransportDispatcher,
  type DispatchOutcome,
} from './transport-dispatcher';

/** A command ready to leave, before its ID conversion is attached. */
type PreparedCommand = Omit<SyncDispatch, 'resolveId'>;

type Dependencies = {
  queue: CommandQueue;
  registry: CommandRegistry;
  serverIds: Pick<ServerIds, 'has'>;
  serverIdAssigner: Pick<ServerIdAssigner, 'assign'>;
  idResolver: Pick<IdResolver, 'forSend'>;
  missingServerIds: Pick<MissingServerIds, 'failDependents'>;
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
  private readonly settler: CommandSettler;
  private readonly scheduler: SyncScheduler;
  private readonly eligibility: EligibilityEvaluator;
  private readonly readiness: SyncReadiness;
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
    this.settler = new CommandSettler({
      queue: deps.queue,
      retry: new RetryPolicy({
        connectivity: deps.connectivity,
        retry: sync.retry,
        classifyError: deps.classifyError,
        isNetworkError: deps.isNetworkError,
      }),
      lifecycle: deps.lifecycle,
      assignServerId: (command, result) =>
        deps.serverIdAssigner.assign(command, result),
      failDependents: (leaving) =>
        deps.missingServerIds.failDependents(leaving),
      onTerminalFailure: deps.onTerminalFailure,
    });
    this.scheduler = new SyncScheduler({
      queue: deps.queue,
      connectivity: deps.connectivity,
      pause: sync.pause,
      mode: this.mode,
      reconnect: sync.reconnect,
      intervalMs: sync.intervalMs,
    });
    this.eligibility = new EligibilityEvaluator(
      deps.registry,
      sync.order,
      deps.serverIds.has,
    );
    this.readiness = new SyncReadiness({
      queue: deps.queue,
      connectivity: deps.connectivity,
      pause: sync.pause,
      eligibility: this.eligibility,
      isRunning: () =>
        this.started && !this.disposed && deps.lifecycle.isActive(),
    });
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

  getSnapshot = (): SyncSnapshot => this.readiness.getSnapshot();

  subscribe = (listener: () => void): (() => void) =>
    this.readiness.subscribe(listener);

  triggerAutomatic(): void {
    if (this.mode === 'automatic') {
      this.trigger();
    }
  }

  trigger(target?: string): void {
    if (
      this.started &&
      !this.disposed &&
      this.readiness.getSnapshot().readyCount > 0
    ) {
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
    const { commands, lanes } = this.eligibility.inspect(
      this.readiness.input(),
    );
    return {
      order: this.eligibility.order,
      mode: this.mode,
      connectivity: this.deps.connectivity.getStatus(),
      paused: this.readiness.isPaused(),
      isSyncing: this.readiness.getSnapshot().isSyncing,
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

  /** Recomputes readiness after an input the scheduler does not observe changed. */
  refresh(): void {
    const nextAttemptAt = this.readiness.refresh(this.active !== undefined);
    this.scheduler.scheduleWakeup(nextAttemptAt);
  }

  private async drain(): Promise<void> {
    while (!this.readiness.gate()) {
      const items = await this.deps.lifecycle.run(() => this.prepareDispatch());
      if (items.length === 0) {
        return;
      }
      for (const { command } of items) {
        this.deps.lifecycle.dispatched(command, command.attempts);
      }
      try {
        const outcomes = await this.dispatch(items);
        await this.deps.lifecycle.run(async () => {
          for (const [index, item] of items.entries()) {
            // A command cleared while it was being sent is abandoned.
            if (!this.deps.queue.get(item.command.id)) {
              this.deps.lifecycle.missing(item.command.id);
              continue;
            }
            await this.settler.settle(
              item.command,
              outcomes[index],
              this.report,
            );
          }
        });
      } finally {
        this.deps.queue.setSendingIds([]);
      }
    }
  }

  /** Sends the commands, each with the conversion of its own IDs. */
  private async dispatch(
    items: readonly PreparedCommand[],
  ): Promise<DispatchOutcome[]> {
    const ids = items.map(({ command }) =>
      this.deps.idResolver.forSend(command),
    );
    const outcomes = await this.dispatcher.send(
      items.map((item, index) => ({
        ...item,
        resolveId: ids[index].resolveId,
      })),
    );
    ids.forEach(({ warnUnconverted }) => warnUnconverted());
    return outcomes;
  }

  private async prepareDispatch(): Promise<PreparedCommand[]> {
    const { queue, registry, lifecycle } = this.deps;
    const refreshed = new Set<string>();
    while (true) {
      const target = this.target;
      const candidates = this.eligibility
        .readyHeads(this.readiness.input())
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
        try {
          return await this.countAttempts(items);
        } catch (error) {
          queue.setSendingIds([]);
          throw error;
        }
      }
      for (const { id } of unread) {
        if (!(await queue.refresh(id))) {
          lifecycle.missing(id);
        }
        refreshed.add(id);
      }
    }
  }

  /**
   * Stores the attempt of each command before it leaves the device.
   *
   * @remarks
   * A command with zero attempts was therefore never sent, even if the page
   * closed before an outcome arrived (ADR-0015).
   */
  private async countAttempts(
    items: readonly PreparedCommand[],
  ): Promise<PreparedCommand[]> {
    const { queue } = this.deps;
    const counted: PreparedCommand[] = [];
    for (const { command, execute } of items) {
      const attempts = command.attempts + 1;
      await queue.update(command.id, { attempts });
      counted.push({ command: { ...command, attempts }, execute });
    }
    return counted;
  }
}
