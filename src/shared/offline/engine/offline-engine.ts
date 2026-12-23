import type { Command, FailureKind } from '../commands/command';
import { CommandQueue, type StoredCommands } from '../commands/command-queue';
import type { ConnectivityMonitor } from '../connectivity/connectivity-monitor';
import { ListenerSet } from '../shared/listener-set';
import type { OfflineStorage } from '../storage/offline-storage';

import {
  CommandMigrator,
  commandVersion,
  definitionVersion,
} from './command-migrator';
import { CommandRegistry, type CommandDefinition } from './command-registry';
import {
  CommandExpiredError,
  ExpiryEvaluator,
  type ExpiryPolicy,
} from './expiry-evaluator';
import type { EngineInspection, WaitingReason } from './inspection';
import {
  SyncEngine,
  type SyncOptions,
  type SyncSnapshot,
  type TerminalFailure,
} from './sync-engine';

/** Storage, connectivity and policies used by an engine. */
export type OfflineEngineOptions = {
  storage: OfflineStorage;
  connectivity: ConnectivityMonitor;
  /** Defaults to waiting for a definition. Strict mode rejects restoration. */
  missingHandler?: 'wait' | 'strict';
  /** Defaults to automatic synchronization. */
  sync?: SyncOptions;
  /** Classifies an unsuccessful send using the application's protocol. */
  classifyError?: (error: unknown, command: Command) => FailureKind;
  /** Chooses whether to keep a terminal failure in the queue. Defaults to retain. */
  onTerminalFailure?: (failure: TerminalFailure) => 'retain' | 'remove';
  /** Classifies transport failures while the monitor still reports online. */
  isNetworkError?: (error: unknown) => boolean;
  /** Defaults to crypto.randomUUID, with a time and counter fallback. */
  generateId?: () => string;
  /**
   * Types removed from the code and what to do with their stored commands at
   * restoration: remove them, or keep them as terminal failures.
   *
   * @remarks
   * `discard` removes a command only when nothing follows it in its lane;
   * otherwise it fails, and the lane waits for a decision (ADR-0011).
   */
  retiredTypes?: Readonly<Record<string, RetiredAction>>;
  /**
   * Validity of pending commands. Off by default; a type's own `expiry`
   * overrides it.
   */
  expiry?: ExpiryPolicy;
};

/** What restoration does with a stored command of a retired type. */
export type RetiredAction = 'discard' | 'fail';

/** Notifications for dispatch, outcomes and handler availability. */
export type EngineEvent =
  | { type: 'dispatched'; command: Command; attempt: number }
  | { type: 'completed'; command: Command; result: unknown; awaited: boolean }
  | {
      type: 'networkError' | 'retryScheduled' | 'failed';
      command: Command;
      error: unknown;
    }
  | {
      type: 'discarded' | 'reopened' | 'handlerAvailable';
      command: Command;
    }
  | { type: 'waitingForHandler'; command: Command; reason: WaitingReason }
  | {
      type: 'migrated';
      command: Command;
      fromType: string;
      fromVersion: number;
    }
  | { type: 'retired'; command: Command; action: RetiredAction }
  | { type: 'expired'; command: Command; action: ExpiryPolicy['action'] }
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

/** Terminal failure recorded for a stored command of a retired type. */
export class CommandRetiredError extends Error {
  readonly commandId: string;

  constructor(commandId: string, type: string) {
    super(`Offline command "${commandId}" has the retired type "${type}".`);
    this.name = 'CommandRetiredError';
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

/** Persists semantic writes and exposes the synchronization lifecycle. */
export class OfflineEngine {
  readonly queue: CommandQueue;
  readonly syncMode: 'automatic' | 'manual';

  private readonly registry: CommandRegistry;
  private readonly migrator = new CommandMigrator();
  private readonly missingHandler: 'wait' | 'strict';
  private readonly retiredTypes: Readonly<Record<string, RetiredAction>>;
  private readonly order: 'fifo' | 'lanes';
  private readonly expiry: ExpiryEvaluator;
  private readonly synchronization: SyncEngine;
  private readonly listeners = new ListenerSet<[EngineEvent]>();
  private readonly waiters = new Map<string, Waiter>();
  private restoration?: Promise<void>;
  private operations: Promise<unknown> = Promise.resolve();

  constructor(options: OfflineEngineOptions) {
    this.missingHandler = options.missingHandler ?? 'wait';
    this.order = options.sync?.order ?? 'fifo';
    this.retiredTypes = { ...options.retiredTypes };
    for (const [type, action] of Object.entries(this.retiredTypes)) {
      if (action !== 'discard' && action !== 'fail') {
        throw new RangeError(
          `Retired offline command type "${type}" needs the action "discard" or "fail".`,
        );
      }
    }
    this.syncMode = options.sync?.mode ?? 'automatic';
    this.queue = new CommandQueue(options.storage, {
      generateId: options.generateId ?? generateId,
    });
    this.registry = new CommandRegistry((type) => this.onRegistered(type), {
      retiredTypes: Object.keys(this.retiredTypes),
    });
    this.expiry = new ExpiryEvaluator(
      this.registry,
      options.expiry,
      this.order,
    );
    this.queue.refreshHandlers((command) => this.canHandle(command));
    this.synchronization = new SyncEngine({
      queue: this.queue,
      registry: this.registry,
      connectivity: options.connectivity,
      sync: options.sync,
      classifyError: options.classifyError,
      isNetworkError: options.isNetworkError,
      onTerminalFailure: options.onTerminalFailure,
      lifecycle: {
        restore: () => this.restore(),
        run: (operation) => this.run(operation),
        isAwaited: (id) => this.waiters.has(id),
        missing: (id) =>
          this.takeWaiter(id)?.reject(new CommandDiscardedError(id)),
        expire: () => this.run(() => this.expireDue()),
        dispatched: (command, attempt) =>
          this.emit({ type: 'dispatched', command, attempt }),
        completed: (command, result) => {
          const waiter = this.takeWaiter(command.id);
          waiter?.resolve(result);
          this.emit({
            type: 'completed',
            command,
            result,
            awaited: Boolean(waiter),
          });
        },
        failed: (command, error) => {
          this.takeWaiter(command.id)?.reject(error);
          this.emit({ type: 'failed', command, error });
        },
        deferred: (command, error) => {
          if (command.lastError?.kind === 'network') {
            this.emit({ type: 'networkError', command, error });
          }
          this.emit({ type: 'retryScheduled', command, error });
        },
        syncError: (error) => this.emit({ type: 'syncError', error }),
      },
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
   * Commands of retired types are discarded or failed first. Strict mode
   * rejects when any other restored command has no registered handler.
   * Declare the missing type and call restore again to recover.
   */
  restore(): Promise<void> {
    this.restoration ??= this.queue
      .restore()
      .then(async () => {
        await this.run(async () => {
          // From the tail, so a run of retired commands at the end of a lane
          // is discarded whole.
          for (const command of [...this.queue.list()].reverse()) {
            await this.retire(command);
          }
          await this.expireDue();
        });
        const missing = this.queue
          .list()
          .filter(
            (command) =>
              !this.registry.isRetired(command.type) &&
              !this.canHandle(command),
          );
        if (this.missingHandler === 'strict' && missing.length) {
          const types = [...new Set(missing.map(({ type }) => type))];
          throw new Error(
            `Offline command handlers missing: ${types.join(', ')}.`,
          );
        }
        for (const command of this.queue.getSnapshot().waitingForHandler) {
          this.emit({
            type: 'waitingForHandler',
            command,
            reason: this.waitingReason(command),
          });
        }
        await this.run(async () => {
          for (const command of this.queue.list()) {
            await this.upgrade(command);
          }
        });
        this.synchronization.start();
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
   * Sends eligible commands. Concurrent calls share the current pass.
   *
   * @remarks
   * With `target`, sends only that command, and only if it is the ready head
   * of its lane. Followers and other lanes wait for a later pass.
   */
  sync(options: { target?: string } = {}): Promise<void> {
    return this.synchronization.requestSync(options.target);
  }

  /** Reads the stable readiness snapshot for an external store. */
  getSyncSnapshot = (): SyncSnapshot => this.synchronization.getSnapshot();

  /** Observes changes to synchronization readiness and activity. */
  subscribeSync = (listener: () => void): (() => void) =>
    this.synchronization.subscribe(listener);

  /** Evaluates the current command queue using the dispatch scheduler. */
  inspect(): EngineInspection {
    return this.synchronization.inspect();
  }

  /** Observes changes to the inputs and decisions exposed by inspect(). */
  subscribeInspection(listener: () => void): () => void {
    return this.synchronization.subscribeInspection(listener);
  }

  /** Reads the command collection directly from the configured storage. */
  inspectStorage(): Promise<StoredCommands> {
    return this.queue.inspectStored();
  }

  /**
   * Whether `retry(id)` accepts the command: it failed, and neither its type
   * is retired nor it expired. Those can only be discarded.
   */
  canRetry(id: string): boolean {
    const command = this.queue.get(id);
    return (
      command?.status === 'failed' &&
      !this.registry.isRetired(command.type) &&
      command.lastError?.kind !== 'expired'
    );
  }

  /**
   * Makes a failed command pending and attempts synchronization if automatic.
   * Manual mode resumes the queue on the next explicit sync.
   */
  async retry(id: string): Promise<void> {
    await this.restore();
    await this.run(async () => {
      const failed = this.queue.get(id);
      if (failed && this.registry.isRetired(failed.type)) {
        throw new Error(
          `Offline command "${id}" has the retired type "${failed.type}" and can only be discarded.`,
        );
      }
      if (failed?.lastError?.kind === 'expired') {
        throw new Error(
          `Offline command "${id}" has expired and can only be discarded.`,
        );
      }
      if (failed?.status === 'failed') {
        await this.queue.update(id, {
          status: 'pending',
          lastError: undefined,
          retryAttempts: 0,
          nextAttemptAt: undefined,
        });
        this.emit({ type: 'reopened', command: this.queue.get(id)! });
        await this.upgrade(this.queue.get(id)!);
        this.synchronization.triggerAutomatic();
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
      if (this.queue.getSnapshot().sendingIds.includes(id)) {
        throw new Error(`Offline command "${id}" is already sending.`);
      }
      await this.queue.remove(id);
      this.takeWaiter(id)?.reject(new CommandDiscardedError(id));
      this.emit({ type: 'discarded', command });
      this.synchronization.triggerAutomatic();
    });
  }

  /** Subscribes to engine outcomes. Returns a function that unsubscribes. */
  subscribe(listener: (event: EngineEvent) => void): () => void {
    return this.listeners.add(listener);
  }

  /** Releases this engine's connectivity subscription. */
  dispose(): void {
    this.synchronization.dispose();
  }

  private async enqueueCommand<P>(
    type: string,
    payload: P,
    onPersisted?: (command: Command<P>) => void,
  ): Promise<Command<P>> {
    if (this.registry.isRetired(type)) {
      throw new Error(`Offline command type "${type}" is retired.`);
    }
    await this.restore();
    return this.run(async () => {
      const wasEmpty = this.queue.list().length === 0;
      const definition = this.registry.get(type);
      const lane = definition?.lane;
      const command = await this.queue.enqueue(type, payload, {
        version: definition ? definitionVersion(definition) : 1,
        lane: lane ? (value, id) => lane(value, { commandId: id }) : undefined,
      });
      // Dispatch and discard wait for this operation, including waiter registration.
      onPersisted?.(command);
      if (!definition) {
        this.emit({
          type: 'waitingForHandler',
          command,
          reason: 'missing-type',
        });
      }
      this.synchronization.checkExpiry();
      if (this.syncMode === 'automatic') {
        this.synchronization.triggerAutomatic();
      } else if (wasEmpty) {
        this.synchronization.trigger(command.id);
      }
      return command;
    });
  }

  private onRegistered(type: string): void {
    const unblocked = this.queue
      .getSnapshot()
      .waitingForHandler.filter(
        (command) =>
          this.registry.resolve(command.type)?.type === type &&
          this.canHandle(command),
      );
    this.queue.refreshHandlers((command) => this.canHandle(command));
    if (this.restoration) {
      void this.restoration
        .then(() =>
          this.run(async () => {
            for (const command of this.queue.list()) {
              if (this.registry.resolve(command.type)?.type === type) {
                await this.upgrade(command);
              }
            }
            for (const { id } of unblocked) {
              const command = this.queue.get(id);
              if (command?.status === 'pending') {
                this.emit({ type: 'handlerAvailable', command });
              }
            }
            this.synchronization.checkExpiry();
            this.synchronization.triggerAutomatic();
          }),
        )
        .catch((error) => this.emit({ type: 'syncError', error }));
    }
  }

  /** Whether the running code can execute the command's stored format. */
  private canHandle(command: Command): boolean {
    const definition = this.registry.resolve(command.type);
    return (
      definition !== undefined &&
      commandVersion(command) <= definitionVersion(definition)
    );
  }

  private waitingReason(command: Command): WaitingReason {
    return this.registry.resolve(command.type)
      ? 'newer-version'
      : 'missing-type';
  }

  /**
   * Applies the configured action to a restored command of a retired type.
   * A discard becomes a failure when later commands share the lane.
   */
  private async retire(command: Command): Promise<void> {
    const configured = this.retiredTypes[command.type];
    if (!configured) return;
    const action =
      configured === 'discard' && this.hasFollowers(command)
        ? 'fail'
        : configured;
    if (action === 'discard') {
      await this.queue.remove(command.id);
      this.emit({ type: 'retired', command, action });
    } else if (action === 'fail') {
      const { name, message } = new CommandRetiredError(
        command.id,
        command.type,
      );
      await this.queue.update(command.id, {
        status: 'failed',
        lastError: { name, message, kind: 'permanent' },
        nextAttemptAt: undefined,
      });
      this.emit({
        type: 'retired',
        command: this.queue.get(command.id) ?? command,
        action,
      });
    }
  }

  /**
   * Removes or fails the commands whose validity ended. Returns how many and
   * the next deadline. Runs inside the engine's operation queue.
   */
  private async expireDue(): Promise<{
    expired: number;
    nextDeadline: number | null;
  }> {
    const { expired, nextDeadline } = this.expiry.evaluate(
      this.queue.list(),
      this.queue.getSnapshot().sendingIds,
      Date.now(),
    );
    for (const { command, action } of expired) {
      const error = new CommandExpiredError(command.id, command.type);
      if (action === 'discard') {
        await this.queue.remove(command.id);
      } else {
        await this.queue.update(command.id, {
          status: 'failed',
          lastError: {
            name: error.name,
            message: error.message,
            kind: 'expired',
          },
          nextAttemptAt: undefined,
        });
      }
      this.takeWaiter(command.id)?.reject(error);
      this.emit({
        type: 'expired',
        command: this.queue.get(command.id) ?? command,
        action,
      });
    }
    return { expired: expired.length, nextDeadline };
  }

  /** Whether a later command shares the command's effective lane. */
  private hasFollowers(command: Command): boolean {
    const lane = (entry: Command) =>
      this.order === 'lanes' ? (entry.lane ?? null) : null;
    return this.queue
      .list()
      .some(
        (entry) =>
          entry.sequence > command.sequence && lane(entry) === lane(command),
      );
  }

  /**
   * Brings a stored command to its declared format: renames a former type,
   * migrates the payload, then assigns the lane. Runs inside the engine's
   * operation queue.
   */
  private async upgrade(stored: Command): Promise<void> {
    const definition = this.registry.resolve(stored.type);
    if (!definition) return;
    try {
      const plan = this.migrator.plan(stored, definition);
      if (plan.status === 'newer') return;
      if (plan.status === 'migrated') {
        await this.queue.rewrite(stored.id, plan);
        const command = this.queue.get(stored.id);
        if (command) {
          this.emit({
            type: 'migrated',
            command,
            fromType: plan.fromType,
            fromVersion: plan.from,
          });
        }
      }
    } catch (error) {
      await this.failMigration(stored, error);
      return;
    }
    const command = this.queue.get(stored.id);
    if (command) {
      await this.assignRegisteredLane(command);
    }
  }

  /** Keeps a command that cannot migrate as a visible terminal failure. */
  private async failMigration(command: Command, error: unknown): Promise<void> {
    const { name, message } =
      error instanceof Error ? error : new Error(String(error));
    await this.queue.update(command.id, {
      status: 'failed',
      lastError: { name, message, kind: 'permanent' },
      nextAttemptAt: undefined,
    });
    this.takeWaiter(command.id)?.reject(error);
    this.emit({
      type: 'failed',
      command: this.queue.get(command.id) ?? command,
      error,
    });
  }

  private async assignRegisteredLane(command: Command): Promise<void> {
    const select = this.registry.get(command.type)?.lane;
    if (select && command.lane === undefined) {
      await this.queue.assignLane(
        command.id,
        select(command.payload, { commandId: command.id }),
      );
    }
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
    this.listeners.notify(event);
  }
}
