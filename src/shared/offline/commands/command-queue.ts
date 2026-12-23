import { ListenerSet, rethrowAsync } from '../shared/listener-set';
import {
  serializeRecord,
  type StorageDurability,
  type OfflineStorage,
} from '../storage/offline-storage';

import type {
  Command,
  CommandEvent,
  CommandPatch,
  QueueSnapshot,
} from './command';

/** Collection and identifier generator used to store commands. */
export type CommandQueueOptions = {
  /** Defaults to `commands`. `null` starts with no collection: nothing is stored. */
  collection?: string | null;
  generateId: () => string;
};

/** A detached read of the queue's own storage collection. */
export type StoredCommands = Readonly<{
  collection: string | null;
  durability: StorageDurability;
  commands: readonly Command[];
}>;

/** Format and lane of a new command. */
export type EnqueueOptions<P> = {
  /** Payload format version. Defaults to 1. */
  version?: number;
  lane?: (payload: P, id: string) => string;
};

type CommandListener = (event: CommandEvent) => void;
const bySequence = (left: Command, right: Command) =>
  left.sequence - right.sequence;

/**
 * Owns durable commands, their FIFO order, and notifications for observers.
 *
 * @remarks
 * Mutating operations run in invocation order and publish only after storage
 * succeeds. Sending and handler availability are in-memory state.
 */
export class CommandQueue {
  private readonly storage: OfflineStorage;
  private collection: string | null;
  private readonly generateId: () => string;
  private readonly listeners = new ListenerSet<[CommandEvent]>((error) =>
    this.reportListenerError(error),
  );
  private nextSequence = 1;
  private operations: Promise<unknown> = Promise.resolve();
  private snapshot: QueueSnapshot = {
    commands: [],
    sendingIds: [],
    waitingForHandler: [],
  };
  private canHandle: (command: Command) => boolean = () => true;

  constructor(storage: OfflineStorage, options: CommandQueueOptions) {
    this.storage = storage;
    this.collection =
      options.collection === undefined ? 'commands' : options.collection;
    this.generateId = options.generateId;
  }

  /** Loads durable commands and resumes sequence allocation above the last item. */
  restore(): Promise<void> {
    return this.run(() => this.load());
  }

  /**
   * Switches to another collection and loads it, as a restoration.
   *
   * @remarks
   * With `null`, the queue is empty and `enqueue` rejects. The caller makes
   * sure nothing is being sent. @internal
   */
  useCollection(collection: string | null): Promise<void> {
    return this.run(async () => {
      this.collection = collection;
      await this.load();
    });
  }

  /** Counts the records stored in a collection. @internal */
  countStored(collection: string): Promise<number> {
    return this.run(
      async () => (await this.storage.list<Command>(collection)).length,
    );
  }

  /**
   * Deletes every record of a collection. When it is the current one, the
   * queue becomes empty. @internal
   */
  clearCollection(collection: string): Promise<readonly Command[]> {
    return this.run(async () => {
      const commands = await this.storage.list<Command>(collection);
      for (const { id } of commands) {
        await this.storage.delete(collection, id);
      }
      if (collection === this.collection) {
        this.publish([], [], { type: 'restored', commands: [] });
      }
      return commands;
    });
  }

  /**
   * Persists a new pending command before publishing it.
   *
   * @remarks
   * The command records the payload format `version`, 1 unless given.
   */
  async enqueue<P>(
    type: string,
    payload: P,
    options: EnqueueOptions<P> = {},
  ): Promise<Command<P>> {
    const encodedPayload = serializeRecord({ payload });

    return this.run(async () => {
      const collection = this.current();
      const id = this.generateId();
      const storedPayload = JSON.parse(encodedPayload).payload as P;
      const lane = options.lane?.(storedPayload, id);
      const command: Command<P> = {
        id,
        type,
        payload: storedPayload,
        ...(lane === undefined ? {} : { lane }),
        status: 'pending',
        attempts: 0,
        createdAt: Date.now(),
        sequence: this.nextSequence,
        version: options.version ?? 1,
      };
      if (
        this.get(command.id) ||
        (await this.storage.get(collection, command.id)) !== undefined
      ) {
        throw new Error(`Duplicate offline command id "${command.id}".`);
      }
      await this.storage.set(collection, command.id, command);
      this.nextSequence += 1;
      this.publish([...this.list(), command], this.snapshot.sendingIds, {
        type: 'enqueued',
        command,
      });
      return command;
    });
  }

  /** Reads the persistent collection in sequence order, without restoring the queue. */
  inspectStored(): Promise<StoredCommands> {
    return this.run(async () => ({
      collection: this.collection,
      durability: this.storage.durability,
      commands:
        this.collection === null
          ? []
          : (await this.storage.list<Command>(this.collection)).sort(
              bySequence,
            ),
    }));
  }

  /** Reads the adapter's declared durability without accessing storage. */
  getDurability(): StorageDurability {
    return this.storage.durability;
  }

  /** Lists commands in ascending persisted sequence. Treat the values as read-only. */
  list(): readonly Command[] {
    return this.snapshot.commands;
  }

  /** Reads a command from the current snapshot. */
  get(id: string): Command | undefined {
    return this.list().find((command) => command.id === id);
  }

  /** Updates a stored command if it still exists in the queue. */
  update(id: string, patch: CommandPatch): Promise<void> {
    return this.run(async () => {
      const current = this.get(id);
      if (!current) {
        return;
      }
      const command = { ...current, ...patch };
      if (command.lastError === undefined) {
        delete command.lastError;
      }
      if (command.nextAttemptAt === undefined) {
        delete command.nextAttemptAt;
      }
      await this.storage.set(this.current(), id, command);
      this.replace(command);
    });
  }

  /** Removes a command after its deletion commits. */
  remove(id: string): Promise<void> {
    return this.run(async () => {
      const command = this.get(id);
      if (command) {
        await this.storage.delete(this.current(), id);
        this.removeFromSnapshot(command);
      }
    });
  }

  /** Marks the command currently being sent without changing storage. */
  setSending(id: string | null): void {
    this.setSendingIds(id === null ? [] : [id]);
  }

  /** Marks all commands in the current transport request. @internal */
  setSendingIds(ids: readonly string[]): void {
    const current = this.snapshot.sendingIds;
    if (
      ids.length !== current.length ||
      ids.some((id, index) => id !== current[index])
    ) {
      this.publish(this.list(), ids, { type: 'sending', id: ids[0] ?? null });
    }
  }

  /** Persists a lane for a record created before lane selection was available. @internal */
  assignLane(id: string, lane: string): Promise<void> {
    return this.run(async () => {
      const current = this.get(id);
      if (current && current.lane === undefined) {
        const command = { ...current, lane };
        await this.storage.set(this.current(), id, command);
        this.replace(command);
      }
    });
  }

  /**
   * Replaces a stored command's type and payload, keeping its identity.
   *
   * @remarks
   * ID, sequence, lane and attempts stay the same. Ignored when the command no
   * longer exists, or already has this type and a version at or above
   * `version`. @internal
   */
  rewrite(
    id: string,
    changes: { type: string; payload: unknown; version: number },
  ): Promise<void> {
    return this.run(async () => {
      const current = this.get(id);
      if (
        current &&
        (current.type !== changes.type ||
          (current.version ?? 1) < changes.version)
      ) {
        const command = {
          ...current,
          type: changes.type,
          payload: JSON.parse(serializeRecord(changes.payload)) as unknown,
          version: changes.version,
        };
        await this.storage.set(this.current(), id, command);
        this.replace(command);
      }
    });
  }

  /** Observes changes. Returns a function that unsubscribes the listener. */
  subscribe = (listener: CommandListener): (() => void) => {
    return this.listeners.add(listener);
  };

  /** Returns the same object until the queue publishes a change. */
  getSnapshot = (): QueueSnapshot => this.snapshot;

  /** Re-reads a record before dispatch and reflects changes made in storage. @internal */
  refresh(id: string): Promise<Command | undefined> {
    return this.run(async () => {
      const stored =
        this.collection === null
          ? undefined
          : await this.storage.get<Command>(this.collection, id);
      const current = this.get(id);
      if (current && !stored) {
        this.removeFromSnapshot(current);
      } else if (
        stored &&
        current &&
        serializeRecord(stored) !== serializeRecord(current)
      ) {
        this.replace(stored);
      }
      return stored;
    });
  }

  /** Updates the derived view when the engine's registry changes. @internal */
  refreshHandlers(canHandle: (command: Command) => boolean): void {
    this.canHandle = canHandle;
    const waitingForHandler = this.getWaiting(this.list());
    const current = this.snapshot.waitingForHandler;
    if (
      waitingForHandler.length !== current.length ||
      waitingForHandler.some((command, index) => command !== current[index])
    ) {
      this.publish(this.list(), this.snapshot.sendingIds, {
        type: 'handlersChanged',
        waitingForHandler,
      });
    }
  }

  /**
   * Reports a listener failure asynchronously so other listeners and queue
   * operations can continue.
   */
  protected reportListenerError(error: unknown): void {
    rethrowAsync(error);
  }

  /** The collection of the records in the snapshot, which needs one. */
  private current(): string {
    if (this.collection === null) {
      throw new Error('The offline command queue has no collection.');
    }
    return this.collection;
  }

  private async load(): Promise<void> {
    const commands =
      this.collection === null
        ? []
        : (await this.storage.list<Command>(this.collection)).sort(bySequence);
    this.nextSequence = (commands.at(-1)?.sequence ?? 0) + 1;
    this.publish(commands, [], { type: 'restored', commands });
  }

  private run<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.operations.then(operation);
    this.operations = result.catch(() => undefined);
    return result;
  }

  private replace(command: Command): void {
    const commands = this.list().map((previous) =>
      previous.id === command.id ? command : previous,
    );
    this.publish(commands, this.snapshot.sendingIds, {
      type: 'updated',
      command,
    });
  }

  private removeFromSnapshot(command: Command): void {
    const sendingIds = this.snapshot.sendingIds.filter(
      (id) => id !== command.id,
    );
    this.publish(
      this.list().filter(({ id }) => id !== command.id),
      sendingIds,
      { type: 'removed', command },
    );
  }

  private getWaiting(commands: readonly Command[]): readonly Command[] {
    return commands.filter(
      (command) => command.status === 'pending' && !this.canHandle(command),
    );
  }

  private publish(
    commands: readonly Command[],
    sendingIds: readonly string[],
    event: CommandEvent,
  ): void {
    this.snapshot = {
      commands,
      sendingIds,
      waitingForHandler: this.getWaiting(commands),
    };
    this.listeners.notify(event);
  }
}
