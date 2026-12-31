import { rethrowAsync } from '../shared/listener-set';
import { SerialOperations } from '../shared/serial-operations';
import {
  serializeRecord,
  type OfflineStorage,
  type StorageDurability,
} from '../storage/offline-storage';

import type {
  Command,
  CommandEvent,
  CommandPatch,
  QueueSnapshot,
} from './command';
import type { DependencySelector } from './command-dependencies';
import {
  applyPatch,
  createCommand,
  editCommand,
  encodePayload,
  rewriteCommand,
  withoutSuperseded,
  type CommandEdit,
  type CommandRewrite,
} from './command-records';
import { CommandStore } from './command-store';
import type { AddressSelectors, CommandAddress } from './command-subject';
import { QueueState } from './queue-state';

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

/** Format, subject, lane and dependencies of a new command. */
export type EnqueueOptions<P> = AddressSelectors<P> & {
  /** Payload format version. Defaults to 1. */
  version?: number;
  /** The records the command depends on. */
  dependsOn?: DependencySelector<P>;
};

/**
 * Owns durable commands, their FIFO order, and notifications for observers.
 *
 * @remarks
 * Mutating operations run in invocation order and publish only after storage
 * succeeds. Sending and handler availability are in-memory state.
 */
export class CommandQueue {
  private readonly store: CommandStore;
  private readonly state = new QueueState((error) =>
    this.reportListenerError(error),
  );
  private readonly generateId: () => string;
  private readonly operations = new SerialOperations();
  private nextSequence = 1;

  constructor(storage: OfflineStorage, options: CommandQueueOptions) {
    this.store = new CommandStore(
      storage,
      options.collection === undefined ? 'commands' : options.collection,
    );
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
      this.store.use(collection);
      await this.load();
    });
  }

  /** Counts the records stored in a collection. @internal */
  countStored(collection: string): Promise<number> {
    return this.run(() => this.store.count(collection));
  }

  /**
   * Deletes every record of a collection. When it is the current one, the
   * queue becomes empty. @internal
   */
  clearCollection(collection: string): Promise<readonly Command[]> {
    return this.run(async () => {
      const commands = await this.store.clear(collection);
      if (collection === this.store.collection) this.state.restore([]);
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
    const encodedPayload = encodePayload(payload);

    return this.run(async () => {
      // Without a collection, rejects before spending an ID.
      this.store.current();
      const command = createCommand<P>(type, encodedPayload, {
        id: await this.newId(),
        sequence: this.nextSequence,
        createdAt: Date.now(),
        version: options.version,
        subject: options.subject,
        lane: options.lane,
        dependsOn: options.dependsOn,
      });
      await this.store.set(command);
      this.nextSequence += 1;
      this.state.add(command);
      return command;
    });
  }

  /** Reads the persistent collection in sequence order, without restoring the queue. */
  inspectStored(): Promise<StoredCommands> {
    return this.run(async () => ({
      collection: this.store.collection,
      durability: this.store.durability,
      commands: await this.store.list(),
    }));
  }

  /** Reads the adapter's declared durability without accessing storage. */
  getDurability(): StorageDurability {
    return this.store.durability;
  }

  /** Lists commands in ascending persisted sequence. Treat the values as read-only. */
  list(): readonly Command[] {
    return this.state.list();
  }

  /** Reads a command from the current snapshot. */
  get(id: string): Command | undefined {
    return this.state.get(id);
  }

  /** Updates a stored command if it still exists in the queue. */
  update(id: string, patch: CommandPatch): Promise<void> {
    return this.run(async () => {
      const current = this.get(id);
      if (current) await this.save(applyPatch(current, patch));
    });
  }

  /** Removes a command after its deletion commits. */
  remove(id: string): Promise<void> {
    return this.run(async () => {
      const command = this.get(id);
      if (command) {
        await this.store.delete(command);
        this.state.remove(command);
      }
    });
  }

  /** Marks the command currently being sent without changing storage. */
  setSending(id: string | null): void {
    this.setSendingIds(id === null ? [] : [id]);
  }

  /** Marks all commands in the current transport request. @internal */
  setSendingIds(ids: readonly string[]): void {
    this.state.setSendingIds(ids);
  }

  /**
   * Persists the subject, lane and dependencies a stored command still lacks,
   * because it was created before its type declared them. Existing ones are
   * kept. @internal
   */
  assignMissing(
    id: string,
    fields: CommandAddress & Pick<Command, 'dependsOn'>,
  ): Promise<void> {
    return this.run(async () => {
      const current = this.get(id);
      if (current) await this.save({ ...fields, ...current });
    });
  }

  /** Replaces a stored command's subject and lane, and nothing else. @internal */
  readdress(id: string, address: CommandAddress): Promise<void> {
    return this.run(async () => {
      const current = this.get(id);
      if (current) await this.save({ ...current, ...address });
    });
  }

  /**
   * Replaces a stored command's type and payload, keeping its identity.
   *
   * @remarks
   * ID, sequence, subject, lane and attempts stay the same. Ignored when the command no
   * longer exists, or already has this type and a version at or above
   * `version`. @internal
   */
  rewrite(id: string, changes: CommandRewrite): Promise<void> {
    return this.run(async () => {
      const current = this.get(id);
      const command = current && rewriteCommand(current, changes);
      if (command) await this.save(command);
    });
  }

  /**
   * Replaces a stored command's content in the same position. Returns it, or
   * `undefined` when it no longer exists.
   *
   * @remarks
   * An ID identifies one content, so a command that was already sent gets a
   * new one (ADR-0015). The edit counts from the first write: the previous
   * record, if its deletion fails, is ignored by the next restoration and
   * deleted before its successor. @internal
   */
  edit(id: string, edit: CommandEdit): Promise<Command | undefined> {
    return this.run(async () => {
      const current = this.get(id);
      if (!current) return undefined;
      const reissued = current.attempts > 0;
      const command = editCommand(
        current,
        edit,
        reissued ? await this.newId() : id,
      );
      await this.store.set(command);
      this.state.replace(command, id);
      if (reissued) {
        await this.store.deleteSuperseded(command).catch(() => undefined);
      }
      return command;
    });
  }

  /** Observes changes. Returns a function that unsubscribes the listener. */
  subscribe = (listener: (event: CommandEvent) => void): (() => void) =>
    this.state.subscribe(listener);

  /** Returns the same object until the queue publishes a change. */
  getSnapshot = (): QueueSnapshot => this.state.getSnapshot();

  /** Re-reads a record before dispatch and reflects changes made in storage. @internal */
  refresh(id: string): Promise<Command | undefined> {
    return this.run(async () => {
      const stored = await this.store.get(id);
      const current = this.get(id);
      if (current && !stored) {
        this.state.remove(current);
      } else if (
        stored &&
        current &&
        serializeRecord(stored) !== serializeRecord(current)
      ) {
        this.state.replace(stored);
      }
      return stored;
    });
  }

  /** Updates the derived view when the engine's registry changes. @internal */
  refreshHandlers(canHandle: (command: Command) => boolean): void {
    this.state.setCanHandle(canHandle);
  }

  /**
   * Reports a listener failure asynchronously so other listeners and queue
   * operations can continue.
   */
  protected reportListenerError(error: unknown): void {
    rethrowAsync(error);
  }

  private async load(): Promise<void> {
    const commands = withoutSuperseded(await this.store.list());
    for (const command of commands) {
      await this.store.deleteSuperseded(command);
    }
    this.nextSequence = (commands.at(-1)?.sequence ?? 0) + 1;
    this.state.restore(commands);
  }

  /** Generates an ID that no command in memory or in storage has. */
  private async newId(): Promise<string> {
    const id = this.generateId();
    if (this.get(id) || (await this.store.get(id)) !== undefined) {
      throw new Error(`Duplicate offline command id "${id}".`);
    }
    return id;
  }

  /** Stores a changed command, then publishes it. */
  private async save(command: Command): Promise<void> {
    await this.store.set(command);
    this.state.replace(command);
  }

  private run<T>(operation: () => Promise<T>): Promise<T> {
    return this.operations.run(operation);
  }
}
