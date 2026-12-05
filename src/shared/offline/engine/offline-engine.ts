import type { Command, CommandError } from '../commands/command';
import { CommandQueue } from '../commands/command-queue';
import type { ConnectivityMonitor } from '../connectivity/connectivity-monitor';
import type { OfflineStorage } from '../storage/offline-storage';

import { CommandRegistry, type CommandDefinition } from './command-registry';

/** Storage, connectivity and policies used by an engine. */
export type OfflineEngineOptions = {
  storage: OfflineStorage;
  connectivity: ConnectivityMonitor;
  /** Defaults to waiting for a definition. Strict mode rejects restoration. */
  missingHandler?: 'wait' | 'strict';
  /** Defaults to automatic synchronization. */
  sync?: { mode?: 'automatic' | 'manual' };
  /** Classifies transport failures while the monitor still reports online. */
  isNetworkError?: (error: unknown) => boolean;
  /** Defaults to crypto.randomUUID, with a time and counter fallback. */
  generateId?: () => string;
};

/** Notifications for dispatch, outcomes and handler availability. */
export type EngineEvent =
  | { type: 'completed'; command: Command; result: unknown; awaited: boolean }
  | { type: 'networkError' | 'failed'; command: Command; error: unknown }
  | {
      type: 'discarded' | 'waitingForHandler' | 'handlerAvailable';
      command: Command;
    }
  | { type: 'syncError'; error: unknown };

/** Rejection delivered to a sender when its queued command is discarded. */
export class CommandDiscardedError extends Error {
  readonly commandId: string;

  constructor(commandId: string) {
    super(`Offline command "${commandId}" was discarded.`);
    this.name = 'CommandDiscardedError';
    this.commandId = commandId;
  }
}

type Waiter = {
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
};

let fallbackSequence = 0;

function generateId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${++fallbackSequence}`
  );
}

function errorDetails(error: unknown): CommandError {
  return error instanceof Error
    ? { name: error.name, message: error.message }
    : { name: 'Error', message: String(error) };
}

/**
 * Persists and dispatches semantic writes using strict FIFO order.
 *
 * @remarks
 * One failed command or missing handler blocks the queue. Dispatch re-reads
 * each record before executing it, but multiple tabs can still send it.
 */
export class OfflineEngine {
  readonly queue: CommandQueue;
  readonly syncMode: 'automatic' | 'manual';

  private readonly registry: CommandRegistry;
  private readonly connectivity: ConnectivityMonitor;
  private readonly missingHandler: 'wait' | 'strict';
  private readonly isNetworkError: (error: unknown) => boolean;
  private readonly unsubscribeConnectivity: () => void;
  private readonly listeners = new Set<(event: EngineEvent) => void>();
  private readonly waiters = new Map<string, Waiter>();
  private restoration?: Promise<void>;
  private syncOperation?: Promise<void>;
  private syncTarget?: string;
  private syncRequested = false;
  private operations: Promise<unknown> = Promise.resolve();

  constructor(options: OfflineEngineOptions) {
    this.connectivity = options.connectivity;
    this.missingHandler = options.missingHandler ?? 'wait';
    this.syncMode = options.sync?.mode ?? 'automatic';
    this.isNetworkError = options.isNetworkError ?? (() => false);
    this.queue = new CommandQueue(options.storage, {
      generateId: options.generateId ?? generateId,
    });
    this.registry = new CommandRegistry((type) => this.onRegistered(type));
    this.queue.refreshHandlers((type) => Boolean(this.registry.get(type)));
    this.unsubscribeConnectivity = this.connectivity.subscribe((status) => {
      if (
        status === 'online' &&
        this.syncMode === 'automatic' &&
        this.queue.list().length > 0
      ) {
        this.requestSync();
      }
    });
  }

  /** Registers the first definition for a command type. */
  define<P, R>(definition: CommandDefinition<P, R>): void {
    this.registry.define(definition);
  }

  /**
   * Loads persistent commands once per engine and starts automatic sync if online.
   *
   * @remarks
   * Strict mode rejects when any restored command has no registered handler.
   * Declare the missing type and call restore again to recover.
   */
  restore(): Promise<void> {
    this.restoration ??= this.queue
      .restore()
      .then(() => {
        const missing = this.queue
          .list()
          .filter(({ type }) => !this.registry.get(type));
        if (this.missingHandler === 'strict' && missing.length) {
          const types = [...new Set(missing.map(({ type }) => type))];
          throw new Error(
            `Offline command handlers missing: ${types.join(', ')}.`,
          );
        }
        for (const command of this.queue.getSnapshot().waitingForHandler) {
          this.emit({ type: 'waitingForHandler', command });
        }
        if (
          !this.syncOperation &&
          this.syncMode === 'automatic' &&
          this.queue.list().length
        ) {
          this.requestSync();
        }
      })
      .catch((error: unknown) => {
        this.restoration = undefined;
        throw error;
      });
    return this.restoration;
  }

  /** Resolves as soon as the command is durably enqueued. */
  enqueue<P>(type: string, payload: P): Promise<Command<P>> {
    return this.enqueueCommand(type, payload);
  }

  /** Enqueues a command and resolves with the eventual result from its handler. */
  send<R = unknown>(type: string, payload: unknown): Promise<R> {
    return new Promise<R>((resolve, reject) => {
      void this.enqueueCommand(type, payload, (command) => {
        this.waiters.set(command.id, {
          resolve: resolve as Waiter['resolve'],
          reject,
        });
      }).catch(reject);
    });
  }

  /**
   * Sends pending commands, starting at the head of the queue.
   *
   * @remarks
   * Concurrent calls share the same promise. A network error ends the current
   * pass. Each subsequent dispatch needs an external trigger.
   */
  sync(): Promise<void> {
    if (this.syncTarget !== undefined) {
      this.syncTarget = undefined;
      this.syncRequested = true;
    }
    return this.startSync();
  }

  private startSync(): Promise<void> {
    this.syncOperation ??= Promise.resolve().then(async () => {
      try {
        await this.restore();
        do {
          this.syncRequested = false;
          if (!(await this.drain())) {
            break;
          }
        } while (this.syncRequested);
      } finally {
        this.syncOperation = undefined;
        this.syncTarget = undefined;
      }
    });
    return this.syncOperation;
  }

  /**
   * Makes a failed command pending and attempts synchronization if automatic.
   * Manual mode resumes the queue on the next explicit sync.
   */
  async retry(id: string): Promise<void> {
    await this.restore();
    await this.run(async () => {
      if (this.queue.get(id)?.status === 'failed') {
        await this.queue.update(id, {
          status: 'pending',
          lastError: undefined,
        });
        if (this.syncMode === 'automatic') {
          this.requestSync();
        }
      }
    });
  }

  /**
   * Removes a queued command and rejects its waiter, if any.
   *
   * @remarks
   * A command whose handler is already executing cannot be discarded.
   */
  async discard(id: string): Promise<void> {
    await this.restore();
    await this.run(async () => {
      const command = this.queue.get(id);
      if (!command) {
        return;
      }
      if (this.queue.getSnapshot().sendingId === id) {
        throw new Error(`Offline command "${id}" is already sending.`);
      }
      await this.queue.remove(id);
      this.takeWaiter(id)?.reject(new CommandDiscardedError(id));
      this.emit({ type: 'discarded', command });
      if (this.syncMode === 'automatic') {
        this.requestSync();
      }
    });
  }

  /** Subscribes to engine outcomes. Returns a function that unsubscribes. */
  subscribe(listener: (event: EngineEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Releases this engine's connectivity subscription. */
  dispose(): void {
    this.unsubscribeConnectivity();
  }

  private async enqueueCommand<P>(
    type: string,
    payload: P,
    onPersisted?: (command: Command<P>) => void,
  ): Promise<Command<P>> {
    await this.restore();
    return this.run(async () => {
      const wasEmpty = this.queue.list().length === 0;
      const command = await this.queue.enqueue(type, payload);
      // Dispatch and discard wait for this operation, including waiter registration.
      onPersisted?.(command);
      if (!this.registry.get(type)) {
        this.emit({ type: 'waitingForHandler', command });
      }
      if (this.syncMode === 'automatic') {
        this.requestSync();
      } else if (wasEmpty) {
        this.requestSync(command.id);
      }
      return command;
    });
  }

  private onRegistered(type: string): void {
    const unblocked = this.queue
      .getSnapshot()
      .waitingForHandler.filter((command) => command.type === type);
    this.queue.refreshHandlers((kind) => Boolean(this.registry.get(kind)));
    for (const command of unblocked) {
      this.emit({ type: 'handlerAvailable', command });
    }
    if (unblocked.length && this.syncMode === 'automatic') {
      this.requestSync();
    }
  }

  private requestSync(target?: string): void {
    if (!this.connectivity.isOnline() || this.queue.list().length === 0) {
      return;
    }
    if (this.syncOperation) {
      if (this.syncTarget !== undefined) {
        this.syncTarget = target;
      }
      this.syncRequested = true;
    } else {
      this.syncTarget = target;
      void this.startSync().catch((error: unknown) =>
        this.emit({ type: 'syncError', error }),
      );
    }
  }

  private async drain(): Promise<boolean> {
    while (this.connectivity.isOnline()) {
      const attempt = await this.run(() => this.prepareAttempt());
      if (!attempt) {
        return true;
      }

      const { command, definition } = attempt;
      try {
        let result: unknown;
        try {
          result = await definition.execute(command.payload);
        } catch (error) {
          const canContinue = await this.run(() =>
            this.recordFailure(command, error),
          );
          if (!canContinue) {
            return false;
          }
          continue;
        }

        await this.run(async () => {
          await this.queue.remove(command.id);
          const waiter = this.takeWaiter(command.id);
          waiter?.resolve(result);
          this.emit({
            type: 'completed',
            command,
            result,
            awaited: Boolean(waiter),
          });
        });
      } finally {
        this.queue.setSending(null);
      }
    }
    return true;
  }

  private async prepareAttempt(): Promise<
    { command: Command; definition: CommandDefinition } | undefined
  > {
    for (const queued of this.queue.list()) {
      if (this.syncTarget !== undefined && queued.id !== this.syncTarget) {
        return undefined;
      }
      const command = await this.queue.refresh(queued.id);
      if (!command) {
        this.takeWaiter(queued.id)?.reject(
          new CommandDiscardedError(queued.id),
        );
        continue;
      }
      const definition = this.registry.get(command.type);
      if (
        !definition ||
        command.status === 'failed' ||
        !this.connectivity.isOnline()
      ) {
        return undefined;
      }
      this.queue.setSending(command.id);
      return { command, definition };
    }
  }

  private async recordFailure(
    command: Command,
    error: unknown,
  ): Promise<boolean> {
    const attempts = command.attempts + 1;
    const lastError = errorDetails(error);
    if (!this.connectivity.isOnline() || this.isNetworkError(error)) {
      await this.queue.update(command.id, { attempts, lastError });
      this.emit({
        type: 'networkError',
        command: { ...command, attempts, lastError },
        error,
      });
      return false;
    }

    const waiter = this.waiters.get(command.id);
    if (waiter && attempts === 1) {
      await this.queue.remove(command.id);
    } else {
      await this.queue.update(command.id, {
        status: 'failed',
        attempts,
        lastError,
      });
    }
    this.takeWaiter(command.id)?.reject(error);
    this.emit({
      type: 'failed',
      command: { ...command, status: 'failed', attempts, lastError },
      error,
    });
    return Boolean(waiter && attempts === 1);
  }

  private takeWaiter(id: string): Waiter | undefined {
    const waiter = this.waiters.get(id);
    this.waiters.delete(id);
    return waiter;
  }

  private run<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.operations.then(operation);
    this.operations = result.catch(() => undefined);
    return result;
  }

  private emit(event: EngineEvent): void {
    this.listeners.forEach((listener) => {
      try {
        listener(event);
      } catch (error) {
        queueMicrotask(() => {
          throw error;
        });
      }
    });
  }
}
