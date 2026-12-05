import { OfflineStorage, serializeRecord } from './offline-storage';

/** Browser storage and a namespace that belongs to this application. */
export type WebStorageOptions = {
  storage: Storage;
  namespace: string;
};

/**
 * Stores one JSON record per Web Storage entry.
 *
 * @remarks
 * Collection names cannot contain a colon. The browser's sessionStorage
 * reports session durability. Other injected storage reports persistent.
 */
export class WebStorage extends OfflineStorage {
  readonly durability: 'session' | 'persistent';
  private readonly storage: Storage;
  private readonly namespace: string;

  constructor({ storage, namespace }: WebStorageOptions) {
    super();
    this.storage = storage;
    this.namespace = namespace;
    this.durability = this.isSessionStorage(storage) ? 'session' : 'persistent';
  }

  async get<T>(collection: string, key: string): Promise<T | undefined> {
    const value = this.storage.getItem(this.prefix(collection) + key);
    return value === null ? undefined : JSON.parse(value);
  }

  async set(collection: string, key: string, value: unknown): Promise<void> {
    this.storage.setItem(this.prefix(collection) + key, serializeRecord(value));
  }

  async delete(collection: string, key: string): Promise<void> {
    this.storage.removeItem(this.prefix(collection) + key);
  }

  async list<T>(collection: string): Promise<T[]> {
    const prefix = this.prefix(collection);
    const records: T[] = [];
    for (let index = 0; index < this.storage.length; index += 1) {
      const key = this.storage.key(index);
      if (key?.startsWith(prefix)) {
        const value = this.storage.getItem(key);
        if (value !== null) {
          records.push(JSON.parse(value));
        }
      }
    }
    return records;
  }

  private prefix(collection: string): string {
    if (collection.includes(':')) {
      throw new TypeError(
        'Web Storage collection names cannot contain a colon.',
      );
    }
    return `${this.namespace}:${collection}:`;
  }

  private isSessionStorage(storage: Storage): boolean {
    try {
      return storage === globalThis.sessionStorage;
    } catch {
      // Access to the global Web Storage can be disabled even with an injected store.
      return false;
    }
  }
}
