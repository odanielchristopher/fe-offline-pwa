import type { Command, FailureKind } from '../commands/command';
import { CommandQueue, type StoredCommands } from '../commands/command-queue';
import type { ConnectivityMonitor } from '../connectivity/connectivity-monitor';
import { ListenerSet } from '../shared/listener-set';
import { defaultIdGenerator } from '../shared/uuid';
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
import { OwnerScope, type OwnerOptions } from './owner-scope';
import {
  SyncEngine,
  type SyncOptions,
  type SyncSnapshot,
  type TerminalFailure,
} from './sync-engine';
import type { SyncReport } from './sync-report';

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
  /**
   * Creates command IDs, which must be unique across devices. Defaults to
   * `crypto.randomUUID()`, then a UUID from `crypto.getRandomValues()`;
   * without either, construction throws and asks for this option.
   */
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
  /**
   * Gives the queue one owner at a time. Without it, there is a single queue.
   * With it, nothing is stored or sent until `setOwner` names one.
   */
  owner?: OwnerOptions;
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
  | { type: 'ownerChanged'; owner: string | null; previous: string | null }
  | { type: 'ownerCleared'; owner: string; commands: readonly Command[] }
  | { type: 'syncCompleted'; report: SyncReport }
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

/** Rejection for a sender whose command belongs to an owner who left. */
export class CommandOwnerChangedError extends Error {
  readonly commandId: string;

  constructor(commandId: string) {
    super(
      `Offline command "${commandId}" belongs to an owner who is no longer current.`,
    );
    this.name = 'CommandOwnerChangedError';
    this.commandId = commandId;
  }
}

type Waiter = {
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
};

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
  private readonly owner?: OwnerScope;
  private ownerTransition: Promise<unknown> = Promise.resolve();
  private switching = false;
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
    this.owner = options.owner
      ? new OwnerScope(options.storage, options.owner)
      : undefined;
    this.queue = new CommandQueue(options.storage, {
      generateId: options.generateId ?? defaultIdGenerator(),
      // With an owner, no collection is open until setOwner names one.
      ...(this.owner ? { collection: null } : {}),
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
        isActive: () =>
          !this.owner || (this.owner.current !== null && !this.switching),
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
        passCompleted: (report) => this.emit({ type: 'syncCompleted', report }),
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
        await this.prepareLoaded();
        this.synchronization.start();
      })
      .catch((error: unknown) => {
        this.restoration = undefined;
        throw error;
      });
    return this.restoration;
  }

  /** The current owner: `null` when none, `undefined` without the `owner` option. */
  getOwner(): string | null | undefined {
    return this.owner ? this.owner.current : undefined;
  }

  /**
   * Makes `owner` the owner of the queue, or leaves it with none.
   *
   * @remarks
   * Stops new sends and waits for the current one. When `owner` differs from
   * the last owner stored on this device, `onChange` decides between keeping
   * and clearing that owner's data. Senders still waiting for a result reject
   * with {@link CommandOwnerChangedError}. Then the queue loads the new
   * owner's commands, which are migrated and expired as on restoration.
   * Writes wait until the change ends. In strict mode a missing handler
   * rejects after the change, with the other commands already prepared.
   */
  setOwner(owner: string | null): Promise<void> {
    return this.inOwnerTransition(async (scope) => {
      if (owner !== null) OwnerScope.validate(owner);
      await this.restore();
      if (owner === scope.current) return;
      this.switching = true;
      this.synchronization.refresh();
      try {
        await this.switchOwner(scope, owner);
        await this.prepareLoaded();
      } finally {
        // Triggers that fired during the switch found the engine inactive.
        this.synchronization.checkExpiry();
        this.synchronization.triggerAutomatic();
      }
    });
  }

  /** Waits for the current send and moves the queue to `owner`'s collection. */
  private async switchOwner(
    scope: OwnerScope,
    owner: string | null,
  ): Promise<void> {
    try {
      await this.synchronization.idle();
      await this.run(async () => {
        const previous = scope.current;
        if (owner !== null) {
          const last = await scope.last();
          if (last !== undefined && last !== owner) {
            const pendingCount = await this.queue.countStored(
              OwnerScope.collection(last),
            );
            const action = await scope.decide({
              previous: last,
              next: owner,
              pendingCount,
            });
            if (action === 'clear') await this.eraseOwner(scope, last);
          }
          await scope.remember(owner);
        }
        for (const id of [...this.waiters.keys()]) {
          this.takeWaiter(id)?.reject(new CommandOwnerChangedError(id));
        }
        await this.queue.useCollection(
          owner === null ? null : OwnerScope.collection(owner),
        );
        scope.current = owner;
        this.emit({ type: 'ownerChanged', owner, previous });
      });
    } finally {
      this.switching = false;
      this.synchronization.refresh();
    }
  }

  /**
   * Erases an owner's commands and the data of every `owner.stores` entry.
   *
   * @remarks
   * For the current owner, sends in progress are abandoned: their results are
   * ignored, but a request that already reached the server may still be
   * applied there. Senders waiting for a result reject with
   * {@link CommandDiscardedError}. The owner stays current, with an empty
   * queue. Ask the person before calling it: pending writes are lost.
   */
  clearOwner(owner: string): Promise<void> {
    return this.inOwnerTransition(async (scope) => {
      OwnerScope.validate(owner);
      await this.restore();
      await this.run(() => this.eraseOwner(scope, owner));
      this.synchronization.checkExpiry();
    });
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
   * Sends eligible commands. Concurrent calls share the current pass and
   * resolve with its report, also delivered by the `syncCompleted` event.
   *
   * @remarks
   * With `target`, sends only that command, and only if it is the ready head
   * of its lane. Followers and other lanes wait for a later pass.
   */
  sync(options: { target?: string } = {}): Promise<SyncReport> {
    return this.synchronization.requestSync(options.target);
  }

  /** Reads the stable readiness snapshot for an external store. */
  getSyncSnapshot = (): SyncSnapshot => this.synchronization.getSnapshot();

  /** Observes changes to synchronization readiness and activity. */
  subscribeSync = (listener: () => void): (() => void) =>
    this.synchronization.subscribe(listener);

  /** Evaluates the current command queue using the dispatch scheduler. */
  inspect(): EngineInspection {
    const inspection = this.synchronization.inspect();
    return this.owner
      ? { ...inspection, owner: this.owner.current }
      : inspection;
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
   * Whether `retry(id)` accepts the command: it failed, its type is not
   * retired, and it neither expired nor outlived its validity while failed
   * (ADR-0012, ADR-0013). Those can only be discarded.
   */
  canRetry(id: string): boolean {
    const command = this.queue.get(id);
    return (
      command?.status === 'failed' && this.retryRefusal(command) === undefined
    );
  }

  /** Why a failed command cannot be retried, or `undefined` when it can. */
  private retryRefusal(command: Command): string | undefined {
    if (this.registry.isRetired(command.type)) {
      return `has the retired type "${command.type}"`;
    }
    if (command.lastError?.kind === 'expired') {
      return 'has expired';
    }
    if (this.expiry.isPastDeadline(command, Date.now())) {
      return 'is older than its validity';
    }
    return undefined;
  }

  /**
   * Makes a failed command pending and attempts synchronization if automatic.
   * Manual mode resumes the queue on the next explicit sync.
   */
  async retry(id: string): Promise<void> {
    await this.restore();
    await this.run(async () => {
      const failed = this.queue.get(id);
      if (failed?.status !== 'failed') return;
      const refusal = this.retryRefusal(failed);
      if (refusal) {
        throw new Error(
          `Offline command "${id}" ${refusal} and can only be discarded.`,
        );
      }
      await this.queue.update(id, {
        status: 'pending',
        lastError: undefined,
        retryAttempts: 0,
        nextAttemptAt: undefined,
      });
      this.emit({ type: 'reopened', command: this.queue.get(id)! });
      await this.upgrade(this.queue.get(id)!);
      this.synchronization.triggerAutomatic();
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
    await this.ownerTransition;
    return this.run(async () => {
      if (this.owner && this.owner.current === null) {
        throw new Error(
          'The offline engine has no owner; call setOwner first.',
        );
      }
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

  /**
   * Upgrades, retires, expires and checks the commands the queue just loaded,
   * on restoration or after an owner change.
   */
  private async prepareLoaded(): Promise<void> {
    await this.run(async () => {
      // Upgrading first gives declared commands their lanes, which the
      // retired and expired discards check.
      for (const command of this.queue.list()) {
        await this.upgrade(command);
      }
      // From the tail, so a run of retired commands at the end of a lane
      // is discarded whole.
      for (const command of [...this.queue.list()].reverse()) {
        await this.retire(command);
      }
      await this.expireDue();
    });
    for (const command of this.queue.getSnapshot().waitingForHandler) {
      this.emit({
        type: 'waitingForHandler',
        command,
        reason: this.waitingReason(command),
      });
    }
    // Strict mode rejects last, so the commands that can run are ready even
    // when it does.
    const missing = this.queue
      .list()
      .filter(
        (command) =>
          !this.registry.isRetired(command.type) && !this.canHandle(command),
      );
    if (this.missingHandler === 'strict' && missing.length) {
      const types = [...new Set(missing.map(({ type }) => type))];
      throw new Error(`Offline command handlers missing: ${types.join(', ')}.`);
    }
  }

  /** Serializes owner changes and clears, which need the `owner` option. */
  private inOwnerTransition(
    operation: (scope: OwnerScope) => Promise<void>,
  ): Promise<void> {
    const scope = this.owner;
    if (!scope) {
      return Promise.reject(
        new Error('The offline engine was created without the owner option.'),
      );
    }
    const result = this.ownerTransition.then(() => operation(scope));
    this.ownerTransition = result.catch(() => undefined);
    return result;
  }

  /** Deletes an owner's commands and other stores. Runs in the operation queue. */
  private async eraseOwner(scope: OwnerScope, owner: string): Promise<void> {
    const commands = await this.queue.clearCollection(
      OwnerScope.collection(owner),
    );
    for (const { id } of commands) {
      this.takeWaiter(id)?.reject(new CommandDiscardedError(id));
    }
    await scope.clearStores(owner);
    this.emit({ type: 'ownerCleared', owner, commands });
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
    expired: readonly string[];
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
    return {
      expired: expired.map(({ command }) => command.id),
      nextDeadline,
    };
  }

  /**
   * Whether a later command shares the command's effective lane. A later
   * command that still waits for its handler has no lane yet and may join any,
   * so it counts as a follower.
   */
  private hasFollowers(command: Command): boolean {
    const lane = (entry: Command) =>
      this.order === 'lanes' ? (entry.lane ?? null) : null;
    return this.queue
      .list()
      .some(
        (entry) =>
          entry.sequence > command.sequence &&
          (lane(entry) === lane(command) ||
            (this.order === 'lanes' &&
              entry.lane === undefined &&
              !this.canHandle(entry))),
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
