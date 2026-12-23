import type { Command } from '../commands/command';
import { CommandQueue, type StoredCommands } from '../commands/command-queue';
import { ListenerSet } from '../shared/listener-set';
import { SerialOperations } from '../shared/serial-operations';
import { defaultIdGenerator } from '../shared/uuid';

import { CommandRegistry, type CommandDefinition } from './command-registry';
import type { EngineEvent } from './engine-events';
import type { OfflineEngineOptions } from './engine-options';
import { CommandDiscardedError, CommandOwnerChangedError } from './errors';
import type { EngineInspection } from './inspection';
import { definitionVersion } from './lifecycle/command-migrator';
import { CommandUpgrader } from './lifecycle/command-upgrader';
import { ExpiryEvaluator } from './lifecycle/expiry-evaluator';
import { RecordLifecycle } from './lifecycle/record-lifecycle';
import { RetiredTypes } from './lifecycle/retired-types';
import { OwnerScope } from './owner-scope';
import { PendingCallers } from './pending-callers';
import { SyncEngine, type SyncSnapshot } from './sync-engine';
import type { SyncReport } from './sync-report';

/** Persists semantic writes and exposes the synchronization lifecycle. */
export class OfflineEngine {
  readonly queue: CommandQueue;
  readonly syncMode: 'automatic' | 'manual';

  private readonly registry: CommandRegistry;
  private readonly upgrader: CommandUpgrader;
  private readonly lifecycle: RecordLifecycle;
  private readonly synchronization: SyncEngine;
  private readonly owner?: OwnerScope;
  private ownerTransition: Promise<unknown> = Promise.resolve();
  private switching = false;
  private readonly listeners = new ListenerSet<[EngineEvent]>();
  private readonly callers = new PendingCallers();
  private restoration?: Promise<void>;
  private readonly operations = new SerialOperations();

  constructor(options: OfflineEngineOptions) {
    const order = options.sync?.order ?? 'fifo';
    const retiredTypes = new RetiredTypes(options.retiredTypes);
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
      retiredTypes: retiredTypes.types,
    });
    const emit = (event: EngineEvent) => this.emit(event);
    this.upgrader = new CommandUpgrader({
      queue: this.queue,
      registry: this.registry,
      callers: this.callers,
      emit,
    });
    this.lifecycle = new RecordLifecycle({
      queue: this.queue,
      registry: this.registry,
      upgrader: this.upgrader,
      retiredTypes,
      expiry: new ExpiryEvaluator(this.registry, options.expiry, order),
      order,
      missingHandler: options.missingHandler ?? 'wait',
      callers: this.callers,
      emit,
    });
    this.queue.refreshHandlers((command) => this.lifecycle.canHandle(command));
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
        isAwaited: (id) => this.callers.has(id),
        missing: (id) => this.callers.reject(id, new CommandDiscardedError(id)),
        expire: () => this.run(() => this.lifecycle.expireDue()),
        dispatched: (command, attempt) =>
          this.emit({ type: 'dispatched', command, attempt }),
        completed: (command, result) => {
          const awaited = this.callers.resolve(command.id, result);
          this.emit({ type: 'completed', command, result, awaited });
        },
        failed: (command, error) => {
          this.callers.reject(command.id, error);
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
        this.callers.rejectAll((id) => new CommandOwnerChangedError(id));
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
        this.callers.add(command.id, {
          resolve: resolve as (value: unknown) => void,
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
      command?.status === 'failed' &&
      this.lifecycle.retryRefusal(command) === undefined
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
      if (failed?.status !== 'failed') return;
      const refusal = this.lifecycle.retryRefusal(failed);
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
      await this.upgrader.upgrade(this.queue.get(id)!);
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
      this.callers.reject(id, new CommandDiscardedError(id));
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
    const unblocked = this.lifecycle.unblockedBy(type);
    this.queue.refreshHandlers((command) => this.lifecycle.canHandle(command));
    if (this.restoration) {
      void this.restoration
        .then(() =>
          this.run(async () => {
            await this.upgrader.upgradeType(type);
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
   * Prepares the commands the queue just loaded, on restoration or after an
   * owner change. Strict mode rejects last, so the commands that can run are
   * ready even when it does.
   */
  private async prepareLoaded(): Promise<void> {
    await this.run(() => this.lifecycle.prepare());
    this.lifecycle.announceWaiting();
    this.lifecycle.assertHandlers();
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
      this.callers.reject(id, new CommandDiscardedError(id));
    }
    await scope.clearStores(owner);
    this.emit({ type: 'ownerCleared', owner, commands });
  }

  private run<T>(operation: () => Promise<T>): Promise<T> {
    return this.operations.run(operation);
  }

  private emit(event: EngineEvent): void {
    this.listeners.notify(event);
  }
}
