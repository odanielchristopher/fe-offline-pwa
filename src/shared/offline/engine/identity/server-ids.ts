import type { CommandSubject } from '../../commands/command';
import { subjectKey } from '../../commands/command-subject';
import type { OfflineStorage } from '../../storage/offline-storage';

/** The server's ID of a record that this device named. */
export type ServerIdRecord = Readonly<{
  entity: string;
  localId: string;
  serverId: string;
}>;

/**
 * The server IDs known for the records of one storage collection at a time.
 *
 * @remarks
 * An entry has no expiry: a screen may use the temporary ID long after the
 * record was sent. Reads come from memory; writes reach the storage first.
 * Without a collection, nothing is known and writes throw.
 */
export class ServerIds {
  private readonly storage: OfflineStorage;
  private collection: string | null;
  private readonly known = new Map<string, string>();
  /** Per record named by its server ID, the ID this device gave it. */
  private readonly local = new Map<string, string>();

  constructor(storage: OfflineStorage, collection: string | null) {
    this.storage = storage;
    this.collection = collection;
  }

  /** The storage collection of an owner's IDs. */
  static collection(owner?: string): string {
    return owner === undefined
      ? 'server-ids'
      : `server-ids:${encodeURIComponent(owner)}`;
  }

  /** Loads the current collection. */
  restore(): Promise<void> {
    return this.use(this.collection);
  }

  /** Switches to another collection, only after reading it. */
  async use(collection: string | null): Promise<void> {
    const records =
      collection === null
        ? []
        : await this.storage.list<ServerIdRecord>(collection);
    this.collection = collection;
    this.known.clear();
    this.local.clear();
    records.forEach((record) => this.remember(record));
  }

  /** The server's ID of a record, when known. */
  find(record: CommandSubject): string | undefined {
    return this.known.get(subjectKey(record));
  }

  /** Whether the server's ID of a record is known. */
  readonly has = (record: CommandSubject): boolean =>
    this.known.has(subjectKey(record));

  /** The record under the ID this device gave it, whichever ID names it. */
  readonly toLocal = ({ entity, id }: CommandSubject): CommandSubject => ({
    entity,
    id: this.local.get(subjectKey({ entity, id })) ?? id,
  });

  /** Stores the server's ID of a record. */
  async set({ entity, id }: CommandSubject, serverId: string): Promise<void> {
    if (this.collection === null) {
      throw new Error('The offline server IDs have no collection.');
    }
    const record: ServerIdRecord = { entity, localId: id, serverId };
    await this.storage.set(this.collection, subjectKey({ entity, id }), record);
    this.remember(record);
  }

  /** Deletes every ID of any collection. */
  async clear(collection: string): Promise<void> {
    for (const { entity, localId } of await this.storage.list<ServerIdRecord>(
      collection,
    )) {
      await this.storage.delete(
        collection,
        subjectKey({ entity, id: localId }),
      );
    }
    if (collection === this.collection) {
      this.known.clear();
      this.local.clear();
    }
  }

  private remember({ entity, localId, serverId }: ServerIdRecord): void {
    this.known.set(subjectKey({ entity, id: localId }), serverId);
    if (localId !== serverId) {
      this.local.set(subjectKey({ entity, id: serverId }), localId);
    }
  }
}
