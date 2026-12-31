import type { Command, CommandSubject } from '../commands/command';
import { CommandQueue, type StoredCommands } from '../commands/command-queue';
import {
  checkSubject,
  filterBySubject,
  type SubjectFilter,
} from '../commands/command-subject';
import { ListenerSet } from '../shared/listener-set';
import { SerialOperations } from '../shared/serial-operations';
import { defaultIdGenerator } from '../shared/uuid';

import { CommandCompactor } from './command-compactor';
import { CommandEditor } from './command-editor';
import { CommandRegistry, type CommandDefinition } from './command-registry';
import { CommandSelectors } from './command-selectors';
import { CommandWriter } from './command-writer';
import type { EngineEvent, EngineEventOf } from './engine-events';
import type { OfflineEngineOptions } from './engine-options';
import { CommandDiscardedError } from './errors';
import { IdResolver } from './identity/id-resolver';
import { MissingServerIds } from './identity/missing-server-ids';
import { ServerIdAssigner } from './identity/server-id-assigner';
import { ServerIds } from './identity/server-ids';
import { SubjectAligner } from './identity/subject-aligner';
import type { EngineInspection } from './inspection';
import { CommandUpgrader } from './lifecycle/command-upgrader';
import { ExpiryEvaluator } from './lifecycle/expiry-evaluator';
import { RecordLifecycle } from './lifecycle/record-lifecycle';
import { RetiredTypes } from './lifecycle/retired-types';
import { OwnerScope } from './owner/owner-scope';
import { OwnerTransitions } from './owner/owner-transitions';
import { PendingCallers } from './pending-callers';
import { SyncEngine } from './sync/sync-engine';
import { SyncOutcomes } from './sync/sync-outcomes';
import type { SyncReport } from './sync/sync-report';
import type { SyncSnapshot } from './sync/sync-types';

/** What `discardSubject` removed and what it left because it was sending. */
export type SubjectDiscard = Readonly<{
  /** IDs of the removed commands, in queue order. */
  discarded: readonly string[];
  /** IDs of the commands kept because their send had already started. */
  sending: readonly string[];
}>;

/** Persists semantic writes and exposes the synchronization lifecycle. */
export class OfflineEngine {
  readonly queue: CommandQueue;
  readonly syncMode: 'automatic' | 'manual';

  private readonly registry: CommandRegistry;
  private readonly serverIds: ServerIds;
  private readonly ids: IdResolver;
  private readonly missingServerIds: MissingServerIds;
  private readonly upgrader: CommandUpgrader;
  private readonly lifecycle: RecordLifecycle;
  private readonly synchronization: SyncEngine;
  private readonly owner?: OwnerTransitions;
  private readonly writer: CommandWriter;
  private readonly editor: CommandEditor;
  private readonly listeners = new ListenerSet<[EngineEvent]>();
  private readonly callers = new PendingCallers();
  private restoration?: Promise<void>;
  private readonly operations = new SerialOperations();

  constructor(options: OfflineEngineOptions) {
    const order = options.sync?.order ?? 'fifo';
    const retiredTypes = new RetiredTypes(options.retiredTypes);
    this.syncMode = options.sync?.mode ?? 'automatic';
    const generateId = options.generateId ?? defaultIdGenerator();
    this.queue = new CommandQueue(options.storage, {
      generateId,
      // With an owner, no collection is open until setOwner names one.
      ...(options.owner ? { collection: null } : {}),
    });
    this.serverIds = new ServerIds(
      options.storage,
      options.owner ? null : ServerIds.collection(),
    );
    this.registry = new CommandRegistry((type) => this.onRegistered(type), {
      retiredTypes: retiredTypes.types,
    });
    const selectors = new CommandSelectors(this.serverIds.toLocal);
    const aligner = new SubjectAligner(this.queue, this.serverIds);
    this.ids = new IdResolver({
      serverIds: this.serverIds,
      queue: this.queue,
      registry: this.registry,
      selectors,
      order,
    });
    const emit = (event: EngineEvent) => this.emit(event);
    this.missingServerIds = new MissingServerIds({
      queue: this.queue,
      registry: this.registry,
      serverIds: this.serverIds,
      callers: this.callers,
      emit,
    });
    this.upgrader = new CommandUpgrader({
      queue: this.queue,
      registry: this.registry,
      selectors,
      callers: this.callers,
      emit,
    });
    this.lifecycle = new RecordLifecycle({
      queue: this.queue,
      registry: this.registry,
      upgrader: this.upgrader,
      aligner,
      missingServerIds: this.missingServerIds,
      retiredTypes,
      expiry: new ExpiryEvaluator(
        this.registry,
        options.expiry,
        order,
        this.serverIds.has,
      ),
      serverIds: this.serverIds,
      order,
      missingHandler: options.missingHandler ?? 'wait',
      callers: this.callers,
      emit,
    });
    this.queue.refreshHandlers((command) => this.lifecycle.canHandle(command));
    this.synchronization = new SyncEngine({
      queue: this.queue,
      registry: this.registry,
      serverIds: this.serverIds,
      serverIdAssigner: new ServerIdAssigner(
        this.registry,
        this.serverIds,
        aligner,
        this.missingServerIds,
        emit,
      ),
      idResolver: this.ids,
      missingServerIds: this.missingServerIds,
      connectivity: options.connectivity,
      sync: options.sync,
      classifyError: options.classifyError,
      isNetworkError: options.isNetworkError,
      onTerminalFailure: options.onTerminalFailure,
      lifecycle: {
        restore: () => this.restore(),
        isActive: () => this.owner?.isActive() ?? true,
        run: (operation) => this.run(operation),
        expire: () => this.run(() => this.lifecycle.expireDue()),
        ...new SyncOutcomes(this.callers, emit).callbacks(),
      },
    });
    this.owner = options.owner
      ? new OwnerTransitions({
          scope: new OwnerScope(options.storage, options.owner),
          queue: this.queue,
          serverIds: this.serverIds,
          callers: this.callers,
          synchronization: this.synchronization,
          run: (operation) => this.run(operation),
          restore: () => this.restore(),
          prepareLoaded: () => this.prepareLoaded(),
          emit,
        })
      : undefined;
    this.editor = new CommandEditor({
      queue: this.queue,
      registry: this.registry,
      selectors,
      callers: this.callers,
      lifecycle: this.lifecycle,
      synchronization: this.synchronization,
      serverIds: this.serverIds,
      missingServerIds: this.missingServerIds,
      order,
      run: (operation) => this.run(operation),
      restore: () => this.restore(),
      emit,
    });
    this.writer = new CommandWriter({
      queue: this.queue,
      registry: this.registry,
      selectors,
      callers: this.callers,
      compactor: new CommandCompactor({
        queue: this.queue,
        registry: this.registry,
        selectors,
        editor: this.editor,
        lifecycle: this.lifecycle,
        order,
        generateId,
      }),
      synchronization: this.synchronization,
      syncMode: this.syncMode,
      owner: this.owner,
      run: (operation) => this.run(operation),
      restore: () => this.restore(),
      emit,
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
    this.restoration ??= this.serverIds
      .restore()
      .then(() => this.queue.restore())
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
    return this.owner ? this.owner.set(owner) : withoutOwnerOption();
  }

  /**
   * Erases an owner's commands, server IDs and the data of every `owner.stores` entry.
   *
   * @remarks
   * For the current owner, sends in progress are abandoned: their results are
   * ignored, but a request that already reached the server may still be
   * applied there. Senders waiting for a result reject with
   * {@link CommandDiscardedError}. The owner stays current, with an empty
   * queue. Ask the person before calling it: pending writes are lost.
   */
  clearOwner(owner: string): Promise<void> {
    return this.owner ? this.owner.clear(owner) : withoutOwnerOption();
  }

  /**
   * Resolves as soon as the command is durably enqueued.
   *
   * @remarks
   * When its type declares `compact`, the write may join a waiting command,
   * and resolves with that one.
   */
  enqueue<P>(type: string, payload: P): Promise<Command<P>> {
    return this.writer.enqueue(type, payload);
  }

  /** Enqueues a command and resolves with the eventual result from its handler. */
  send<R = unknown>(type: string, payload: unknown): Promise<R> {
    return this.writer.send<R>(type, payload);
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
   * Whether `retry(id)` accepts the command: it failed, does not need a server
   * ID that will not arrive, its type is not
   * retired, and it neither expired nor outlived its validity while failed
   * (ADR-0012, ADR-0013). Those can only be edited or discarded, and a
   * retired one only discarded.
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
        throw new Error(`Offline command "${id}" ${refusal}.`);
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
   * Replaces the whole payload of a queued command and resolves with it.
   *
   * @remarks
   * The command becomes pending in the same position, and its validity counts
   * from now. One that was already sent gets a new ID, so the server does not
   * take the new content for a repetition: use the returned command, or the
   * `edited` event, from then on. Whoever waits for `send()` keeps waiting.
   * An expired command becomes sendable again. Rejects, changing nothing, when
   * the command no longer exists, is being sent, has a retired type, is not in
   * the format its type declares, or would move to another subject or lane. Also
   * when its new dependencies would keep it from ever being sent.
   */
  edit<P>(id: string, payload: P): Promise<Command<P>> {
    return this.editor.edit(id, payload);
  }

  /**
   * Removes a queued command and rejects its waiter, if any.
   *
   * @remarks
   * A command whose handler is already executing cannot be discarded. When it
   * would bring a record's server ID, the commands that need the ID fail with
   * the kind `dependency` instead of leaving with it.
   */
  async discard(id: string): Promise<void> {
    await this.restore();
    await this.run(async () => {
      const command = this.queue.get(id);
      if (!command) {
        return;
      }
      if (this.isSending(id)) {
        throw new Error(`Offline command "${id}" is already sending.`);
      }
      await this.missingServerIds.failDependents([command]);
      await this.removeDiscarded(command);
      this.synchronization.triggerAutomatic();
    });
  }

  /**
   * The server's ID of a record, or the given ID while the server's is unknown.
   *
   * @remarks
   * For screens and links that still hold a temporary ID. Reads memory, so it
   * is known only after `restore()`, and only for the current owner. To react
   * when it arrives, listen to `serverIdAssigned`.
   */
  resolveId(entity: string, id: string): string {
    return this.ids.resolve(entity, id);
  }

  /**
   * Lists the queued commands about a subject, in queue order. Without `id`,
   * those of every subject of the entity.
   *
   * @remarks
   * A record created offline is found by its temporary ID and by the server's.
   */
  commandsOf(filter: SubjectFilter): readonly Command[] {
    const { entity, id } = filter;
    const commands = this.queue.list();
    if (id === undefined) return filterBySubject(commands, filter);
    const { toLocal } = this.serverIds;
    const local = toLocal({ entity, id }).id;
    // One queued before the server answered may still have the server's ID.
    return commands.filter(
      ({ subject }) =>
        subject?.entity === entity && toLocal(subject).id === local,
    );
  }

  /**
   * Discards the commands about one subject, except those being sent.
   *
   * @remarks
   * Removes from the last to the first, so an interruption never leaves a
   * command without the ones it followed. What to do about the commands that
   * stayed, listed in `sending`, is up to the application.
   */
  async discardSubject(subject: CommandSubject): Promise<SubjectDiscard> {
    const target = checkSubject(subject);
    await this.restore();
    return this.run(async () => {
      const commands = this.commandsOf(target);
      const sending = commands.filter(({ id }) => this.isSending(id));
      const discarded = commands.filter(({ id }) => !this.isSending(id));
      await this.missingServerIds.failDependents(discarded);
      for (const command of [...discarded].reverse()) {
        await this.removeDiscarded(command);
      }
      if (discarded.length) this.synchronization.triggerAutomatic();
      return {
        discarded: discarded.map(({ id }) => id),
        sending: sending.map(({ id }) => id),
      };
    });
  }

  /** Subscribes to engine outcomes. Returns a function that unsubscribes. */
  subscribe(listener: (event: EngineEvent) => void): () => void {
    return this.listeners.add(listener);
  }

  /** Subscribes to one type of event. Returns a function that unsubscribes. */
  on<T extends EngineEvent['type']>(
    type: T,
    listener: (event: EngineEventOf<T>) => void,
  ): () => void {
    return this.listeners.add((event) => {
      if (event.type === type) listener(event as EngineEventOf<T>);
    });
  }

  /** Releases this engine's connectivity subscription. */
  dispose(): void {
    this.synchronization.dispose();
  }

  private isSending(id: string): boolean {
    return this.queue.getSnapshot().sendingIds.includes(id);
  }

  private async removeDiscarded(command: Command): Promise<void> {
    await this.queue.remove(command.id);
    this.callers.reject(command.id, new CommandDiscardedError(command.id));
    this.emit({ type: 'discarded', command });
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

  private run<T>(operation: () => Promise<T>): Promise<T> {
    return this.operations.run(operation);
  }

  private emit(event: EngineEvent): void {
    this.listeners.notify(event);
  }
}

/** Rejection of an owner method on an engine created without `owner`. */
function withoutOwnerOption(): Promise<never> {
  return Promise.reject(
    new Error('The offline engine was created without the owner option.'),
  );
}
