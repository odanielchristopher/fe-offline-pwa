import type {
  OfflineStorage,
  StorageDurability,
} from '../storage/offline-storage';

import type { Command } from './command';

const bySequence = (left: Command, right: Command) =>
  left.sequence - right.sequence;

/**
 * Reads and writes the commands of one storage collection at a time.
 *
 * @remarks
 * Without a collection, reads find nothing and writes throw.
 */
export class CommandStore {
  private readonly storage: OfflineStorage;
  private name: string | null;

  constructor(storage: OfflineStorage, collection: string | null) {
    this.storage = storage;
    this.name = collection;
  }

  /** The current collection, or `null` when none. */
  get collection(): string | null {
    return this.name;
  }

  /** The adapter's declared durability. */
  get durability(): StorageDurability {
    return this.storage.durability;
  }

  /** Points reads and writes to another collection. */
  use(collection: string | null): void {
    this.name = collection;
  }

  /** The current collection, which writes need. */
  current(): string {
    if (this.name === null) {
      throw new Error('The offline command queue has no collection.');
    }
    return this.name;
  }

  /** The current collection's commands, in sequence order. */
  async list(): Promise<Command[]> {
    if (this.name === null) return [];
    return (await this.storage.list<Command>(this.name)).sort(bySequence);
  }

  get(id: string): Promise<Command | undefined> {
    return this.name === null
      ? Promise.resolve(undefined)
      : this.storage.get<Command>(this.name, id);
  }

  async set(command: Command): Promise<void> {
    await this.storage.set(this.current(), command.id, command);
  }

  async delete(id: string): Promise<void> {
    await this.storage.delete(this.current(), id);
  }

  /** Counts the records of any collection. */
  async count(collection: string): Promise<number> {
    return (await this.storage.list<Command>(collection)).length;
  }

  /** Deletes every record of any collection and returns what it held. */
  async clear(collection: string): Promise<Command[]> {
    const commands = await this.storage.list<Command>(collection);
    for (const { id } of commands) {
      await this.storage.delete(collection, id);
    }
    return commands;
  }
}
