import type { Command, FailureKind } from '../commands/command';
import type { CommandQueue } from '../commands/command-queue';
import type { ConnectivityMonitor } from '../connectivity/connectivity-monitor';

import type { CommandRegistry } from './command-registry';
import {
  SingleCommandTransport,
  type SyncDispatch,
  type SyncResult,
  type SyncTransport,
} from './sync-transport';

/** Synchronization settings. FIFO is the default ordering. */
export type SyncOptions = {
  mode?: 'automatic' | 'manual';
  order?: 'fifo' | 'lanes';
  reconnect?: boolean;
  intervalMs?: number;
  retry?: {
    maxAttempts?: number;
    initialDelayMs?: number;
    maxDelayMs?: number;
  };
  transport?: SyncTransport;
};

/** Readiness information shared by the scheduler and the interface. */
export type SyncSnapshot = Readonly<{
  isSyncing: boolean;
  readyCount: number;
  nextAttemptAt: number | null;
}>;

/** Context for a consumer's decision about a terminal command. */
export type TerminalFailure = Readonly<{
  command: Command;
  kind: FailureKind;
  error: unknown;
  awaited: boolean;
}>;

type SyncLifecycle = {
  restore: () => Promise<void>;
  run: <T>(operation: () => Promise<T>) => Promise<T>;
  isAwaited: (id: string) => boolean;
  missing: (id: string) => void;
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

const DEFAULT_LANE = Symbol('default lane');
const MAX_TIMER_DELAY = 2_147_483_647;

function positiveInteger(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${label} must be a positive integer.`);
  }
  return value;
}

/** Selects, schedules and settles writes. The facade owns callers and events. */
export class SyncEngine {
  private readonly deps: Dependencies;
  private readonly mode: 'automatic' | 'manual';
  private readonly transport: SyncTransport;
  private readonly limit: number;
  private readonly retry: {
    maxAttempts: number;
    initialDelayMs: number;
    maxDelayMs: number;
  };
  private readonly listeners = new Set<() => void>();
  private snapshot: SyncSnapshot = {
    isSyncing: false,
    readyCount: 0,
    nextAttemptAt: null,
  };
  private active?: Promise<void>;
  private target?: string;
  private requested = false;
  private started = false;
  private disposed = false;
  private unsubscribeQueue?: () => void;
  private unsubscribeConnectivity?: () => void;
  private wakeup?: ReturnType<typeof setTimeout>;
  private interval?: ReturnType<typeof setInterval>;

  constructor(deps: Dependencies) {
    this.deps = deps;
    this.mode = deps.sync?.mode ?? 'automatic';
    this.transport = deps.sync?.transport ?? new SingleCommandTransport();
    this.limit = positiveInteger(this.transport.limit, 'Transport limit');
    this.retry = {
      maxAttempts: positiveInteger(
        deps.sync?.retry?.maxAttempts ?? 5,
        'Retry attempts',
      ),
      initialDelayMs: positiveInteger(
        deps.sync?.retry?.initialDelayMs ?? 1_000,
        'Initial retry delay',
      ),
      maxDelayMs: positiveInteger(
        deps.sync?.retry?.maxDelayMs ?? 30_000,
        'Maximum retry delay',
      ),
    };
    if (deps.sync?.intervalMs !== undefined) {
      positiveInteger(deps.sync.intervalMs, 'Sync interval');
    }
  }

  start(): void {
    if (this.started || this.disposed) {
      return;
    }
    this.started = true;
    this.unsubscribeQueue = this.deps.queue.subscribe(() => this.refresh());
    this.unsubscribeConnectivity = this.deps.connectivity.subscribe(
      (status) => {
        this.refresh();
        if (status === 'online' && this.deps.sync?.reconnect !== false) {
          this.triggerAutomatic();
        }
      },
    );
    if (this.mode === 'automatic' && this.deps.sync?.intervalMs !== undefined) {
      this.interval = setInterval(
        () => this.triggerAutomatic(),
        Math.min(this.deps.sync.intervalMs, MAX_TIMER_DELAY),
      );
    }
    this.refresh();
    this.triggerAutomatic();
  }

  getSnapshot = (): SyncSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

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

  requestSync(target?: string): Promise<void> {
    if (this.disposed) {
      return Promise.resolve();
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
      try {
        await this.deps.lifecycle.restore();
        do {
          this.requested = false;
          await this.drain();
        } while (this.requested && !this.disposed);
      } finally {
        this.active = undefined;
        this.target = undefined;
        this.refresh();
      }
    });
    this.refresh();
    return this.active;
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribeQueue?.();
    this.unsubscribeConnectivity?.();
    clearTimeout(this.wakeup);
    clearInterval(this.interval);
    this.refresh();
  }

  private selectReadyHeads(): { ready: Command[]; next: number | null } {
    const ready: Command[] = [];
    let next: number | null = null;
    if (!this.started || this.disposed || !this.deps.connectivity.isOnline()) {
      return { ready, next };
    }
    const { commands, sendingIds } = this.deps.queue.getSnapshot();
    const seen = new Set<string | symbol>();
    const now = Date.now();
    for (const command of commands) {
      const lane =
        this.deps.sync?.order === 'lanes'
          ? (command.lane ?? DEFAULT_LANE)
          : DEFAULT_LANE;
      if (seen.has(lane)) {
        continue;
      }
      seen.add(lane);
      const definition = this.deps.registry.get(command.type);
      if (
        command.status === 'failed' ||
        sendingIds.includes(command.id) ||
        !definition ||
        (this.deps.sync?.order === 'lanes' &&
          definition.lane &&
          command.lane === undefined)
      ) {
        continue;
      }
      if (command.nextAttemptAt !== undefined && command.nextAttemptAt > now) {
        next = Math.min(next ?? command.nextAttemptAt, command.nextAttemptAt);
      } else {
        ready.push(command);
      }
    }
    return { ready, next };
  }

  private refresh(): void {
    const { ready, next } = this.selectReadyHeads();
    const isSyncing = this.active !== undefined;
    if (
      this.snapshot.readyCount !== ready.length ||
      this.snapshot.nextAttemptAt !== next ||
      this.snapshot.isSyncing !== isSyncing
    ) {
      this.snapshot = {
        readyCount: ready.length,
        nextAttemptAt: next,
        isSyncing,
      };
      for (const listener of this.listeners) {
        try {
          listener();
        } catch (error) {
          queueMicrotask(() => {
            throw error;
          });
        }
      }
    }
    this.scheduleWakeup(next);
  }

  private scheduleWakeup(next: number | null): void {
    clearTimeout(this.wakeup);
    if (next !== null) {
      this.wakeup = setTimeout(
        () => {
          this.refresh();
          this.triggerAutomatic();
        },
        Math.min(Math.max(0, next - Date.now()), MAX_TIMER_DELAY),
      );
    }
  }

  private async drain(): Promise<void> {
    while (!this.disposed && this.deps.connectivity.isOnline()) {
      const items = await this.deps.lifecycle.run(() => this.prepareDispatch());
      if (items.length === 0) {
        return;
      }
      try {
        const results = await this.dispatch(items);
        await this.deps.lifecycle.run(async () => {
          for (const [index, item] of items.entries()) {
            await this.settle(item.command, results[index]);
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
      const candidates = this.selectReadyHeads()
        .ready.filter(
          (command) => target === undefined || command.id === target,
        )
        .slice(0, target === undefined ? this.limit : 1);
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

  private async dispatch(
    items: readonly SyncDispatch[],
  ): Promise<readonly (SyncResult & { kind?: FailureKind })[]> {
    let results: readonly SyncResult[];
    try {
      results = await this.transport.send(items);
    } catch (error) {
      return items.map(({ command }) => ({
        id: command.id,
        status: 'error',
        error,
      }));
    }
    const byId = new Map(
      Array.isArray(results)
        ? results
            .filter(
              (result) =>
                result &&
                (result.status === 'success'
                  ? 'result' in result
                  : result.status === 'error' && 'error' in result),
            )
            .map((result: SyncResult) => [result.id, result])
        : [],
    );
    if (
      results?.length !== items.length ||
      byId.size !== items.length ||
      items.some(({ command }) => !byId.has(command.id))
    ) {
      return items.map(({ command }) => ({
        id: command.id,
        status: 'error',
        kind: 'transient',
        error: new Error(
          'Sync transport must return one result per command ID.',
        ),
      }));
    }
    return items.map(({ command }) => byId.get(command.id)!);
  }

  private async settle(
    command: Command,
    outcome: SyncResult & { kind?: FailureKind },
  ): Promise<void> {
    const {
      queue,
      lifecycle,
      classifyError,
      isNetworkError,
      connectivity,
      onTerminalFailure,
    } = this.deps;
    if (outcome.status === 'success') {
      await queue.remove(command.id);
      lifecycle.completed(command, outcome.result);
      return;
    }

    const { error } = outcome;
    const kind =
      outcome.kind ??
      classifyError?.(error, command) ??
      (!connectivity.isOnline() || isNetworkError?.(error)
        ? 'network'
        : 'permanent');
    const attempts = command.attempts + 1;
    const lastError = {
      kind,
      name: error instanceof Error ? error.name : 'Error',
      message: error instanceof Error ? error.message : String(error),
    };
    const retryable = kind === 'network' || kind === 'transient';
    const retryAttempts = (command.retryAttempts ?? 0) + Number(retryable);
    const attempted = { ...command, attempts, retryAttempts, lastError };
    if (retryable && retryAttempts < this.retry.maxAttempts) {
      const delay = Math.min(
        this.retry.maxDelayMs,
        this.retry.initialDelayMs * 2 ** (retryAttempts - 1),
      );
      const pending = { ...attempted, nextAttemptAt: Date.now() + delay };
      await queue.update(command.id, {
        attempts,
        retryAttempts,
        lastError,
        nextAttemptAt: pending.nextAttemptAt,
      });
      lifecycle.deferred(pending, error);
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
    lifecycle.failed(failed, error);
  }
}
