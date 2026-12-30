import type {
  OfflineStorage,
  StorageDurability,
} from '../storage/offline-storage';

import type { Command } from './command';
import { withoutSuperseded } from './command-records';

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

  /**
   * The current collection's records, in sequence order, including superseded
   * ones not deleted yet.
   */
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

  /** Deletes a command, after what is left of the ones it superseded. */
  delete(command: Command): Promise<void> {
    return this.deleteFrom(this.current(), command);
  }

  /** Deletes what is left of the commands that this one superseded. */
  deleteSuperseded(command: Command): Promise<void> {
    return this.deleteSupersededFrom(this.current(), command);
  }

  /** Counts the commands of any collection. */
  async count(collection: string): Promise<number> {
    return withoutSuperseded(await this.storage.list<Command>(collection))
      .length;
  }

  /** Deletes every record of any collection and returns its commands. */
  async clear(collection: string): Promise<Command[]> {
    const commands = withoutSuperseded(
      await this.storage.list<Command>(collection),
    );
    for (const command of commands) {
      await this.deleteFrom(collection, command);
    }
    return commands;
  }

  /**
   * The oldest goes first: a superseded record left without its successor
   * would come back as a command and send the old content.
   */
  private async deleteFrom(
    collection: string,
    command: Command,
  ): Promise<void> {
    await this.deleteSupersededFrom(collection, command);
    await this.storage.delete(collection, command.id);
  }

  private async deleteSupersededFrom(
    collection: string,
    { supersedes }: Command,
  ): Promise<void> {
    if (supersedes === undefined) return;
    const previous = await this.storage.get<Command>(collection, supersedes);
    if (previous) await this.deleteFrom(collection, previous);
  }
}
