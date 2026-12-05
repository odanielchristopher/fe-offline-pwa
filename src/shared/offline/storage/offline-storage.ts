/** Lifetime of records provided by a storage adapter. */
export type StorageDurability = 'memory' | 'session' | 'persistent';

/**
 * Stores JSON records by collection and key.
 *
 * @remarks
 * A write replaces the entire record. Reads return detached JSON values.
 * Lists have no guaranteed order, and deleting an absent key succeeds.
 */
export abstract class OfflineStorage {
  /** Declares how long the adapter keeps records. */
  abstract readonly durability: StorageDurability;
  /** Reads one record, or returns undefined if the key is absent. */
  abstract get<T>(collection: string, key: string): Promise<T | undefined>;
  /** Writes a JSON-serializable value. */
  abstract set(collection: string, key: string, value: unknown): Promise<void>;
  /** Removes one record. */
  abstract delete(collection: string, key: string): Promise<void>;
  /** Reads all records in one collection. */
  abstract list<T>(collection: string): Promise<T[]>;
}

/** Serializes a record with the same JSON semantics on every platform. */
export function serializeRecord(value: unknown): string {
  const json = JSON.stringify(value, (_key, entry: unknown) => {
    if (typeof entry === 'function' || typeof entry === 'symbol') {
      throw new TypeError(
        'Offline storage cannot serialize functions or symbols.',
      );
    }
    return entry;
  });
  if (json === undefined) {
    throw new TypeError('Offline storage requires a JSON-serializable value.');
  }
  return json;
}
