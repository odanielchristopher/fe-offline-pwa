import { OfflineStorage, serializeRecord } from './offline-storage';

/** Keeps detached JSON records in memory for the lifetime of this instance. */
export class MemoryStorage extends OfflineStorage {
  readonly durability = 'memory';
  private readonly collections = new Map<string, Map<string, string>>();

  async get<T>(collection: string, key: string): Promise<T | undefined> {
    const value = this.collections.get(collection)?.get(key);
    return value === undefined ? undefined : JSON.parse(value);
  }

  async set(collection: string, key: string, value: unknown): Promise<void> {
    const json = serializeRecord(value);
    let records = this.collections.get(collection);
    if (!records) {
      records = new Map();
      this.collections.set(collection, records);
    }
    records.set(key, json);
  }

  async delete(collection: string, key: string): Promise<void> {
    this.collections.get(collection)?.delete(key);
  }

  async list<T>(collection: string): Promise<T[]> {
    return Array.from(
      this.collections.get(collection)?.values() ?? [],
      (json) => JSON.parse(json),
    );
  }
}
