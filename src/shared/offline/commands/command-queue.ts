import {
  serializeRecord,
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
  collection?: string;
  generateId: () => string;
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
  private readonly collection: string;
  private readonly generateId: () => string;
  private readonly listeners = new Set<CommandListener>();
  private nextSequence = 1;
  private operations: Promise<unknown> = Promise.resolve();
  private snapshot: QueueSnapshot = {
    commands: [],
    sendingId: null,
    waitingForHandler: [],
  };
  private hasHandler: (type: string) => boolean = () => true;

  constructor(storage: OfflineStorage, options: CommandQueueOptions) {
    this.storage = storage;
    this.collection = options.collection ?? 'commands';
    this.generateId = options.generateId;
  }

  /** Loads durable commands and resumes sequence allocation above the last item. */
  restore(): Promise<void> {
    return this.run(async () => {
      const commands = (await this.storage.list<Command>(this.collection)).sort(
        bySequence,
      );
      this.nextSequence = (commands.at(-1)?.sequence ?? 0) + 1;
      this.publish(commands, null, { type: 'restored', commands });
    });
  }

  /** Persists a new pending command before publishing it. */
  async enqueue<P>(type: string, payload: P): Promise<Command<P>> {
    const encodedPayload = serializeRecord({ payload });

    return this.run(async () => {
      const command: Command<P> = {
        id: this.generateId(),
        type,
        payload: JSON.parse(encodedPayload).payload,
        status: 'pending',
        attempts: 0,
        createdAt: Date.now(),
        sequence: this.nextSequence,
      };
      if (
        this.get(command.id) ||
        (await this.storage.get(this.collection, command.id)) !== undefined
      ) {
        throw new Error(`Duplicate offline command id "${command.id}".`);
      }
      await this.storage.set(this.collection, command.id, command);
      this.nextSequence += 1;
      this.publish([...this.list(), command], this.snapshot.sendingId, {
        type: 'enqueued',
        command,
      });
      return command;
    });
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
      await this.storage.set(this.collection, id, command);
      this.replace(command);
    });
  }

  /** Removes a command after its deletion commits. */
  remove(id: string): Promise<void> {
    return this.run(async () => {
      const command = this.get(id);
      if (command) {
        await this.storage.delete(this.collection, id);
        this.removeFromSnapshot(command);
      }
    });
  }

  /** Marks the command currently being sent without changing storage. */
  setSending(id: string | null): void {
    if (this.snapshot.sendingId !== id) {
      this.publish(this.list(), id, { type: 'sending', id });
    }
  }

  /** Observes changes. Returns a function that unsubscribes the listener. */
  subscribe = (listener: CommandListener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Returns the same object until the queue publishes a change. */
  getSnapshot = (): QueueSnapshot => this.snapshot;

  /** Re-reads a record before dispatch and reflects changes made in storage. @internal */
  refresh(id: string): Promise<Command | undefined> {
    return this.run(async () => {
      const stored = await this.storage.get<Command>(this.collection, id);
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
  refreshHandlers(hasHandler: (type: string) => boolean): void {
    this.hasHandler = hasHandler;
    const waitingForHandler = this.getWaiting(this.list());
    if (waitingForHandler.length !== this.snapshot.waitingForHandler.length) {
      this.publish(this.list(), this.snapshot.sendingId, {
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
    queueMicrotask(() => {
      throw error;
    });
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
    this.publish(commands, this.snapshot.sendingId, {
      type: 'updated',
      command,
    });
  }

  private removeFromSnapshot(command: Command): void {
    const sendingId =
      this.snapshot.sendingId === command.id ? null : this.snapshot.sendingId;
    this.publish(
      this.list().filter(({ id }) => id !== command.id),
      sendingId,
      { type: 'removed', command },
    );
  }

  private getWaiting(commands: readonly Command[]): readonly Command[] {
    return commands.filter(
      (command) =>
        command.status === 'pending' && !this.hasHandler(command.type),
    );
  }

  private publish(
    commands: readonly Command[],
    sendingId: string | null,
    event: CommandEvent,
  ): void {
    this.snapshot = {
      commands,
      sendingId,
      waitingForHandler: this.getWaiting(commands),
    };
    this.listeners.forEach((listener) => {
      try {
        listener(event);
      } catch (error) {
        this.reportListenerError(error);
      }
    });
  }
}
