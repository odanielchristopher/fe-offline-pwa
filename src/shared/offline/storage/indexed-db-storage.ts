import { OfflineStorage, serializeRecord } from './offline-storage';

const STORE = 'records';

/** Name of a database dedicated to offline records. */
export type IndexedDbStorageOptions = { databaseName: string };

/**
 * Persists a JSON record per compound IndexedDB key.
 *
 * @remarks
 * Operations on an instance are serialized. Writes resolve after commit.
 * Use a database name separate from the v1 snapshot database.
 */
export class IndexedDbStorage extends OfflineStorage {
  readonly durability = 'persistent';
  private readonly databaseName: string;
  private operations: Promise<unknown> = Promise.resolve();

  constructor({ databaseName }: IndexedDbStorageOptions) {
    super();
    this.databaseName = databaseName;
  }

  async get<T>(collection: string, key: string): Promise<T | undefined> {
    const value = await this.runTransaction('readonly', (store) =>
      store.get([collection, key]),
    );
    return value === undefined ? undefined : JSON.parse(value);
  }

  async set(collection: string, key: string, value: unknown): Promise<void> {
    const json = serializeRecord(value);
    await this.runTransaction('readwrite', (store) =>
      store.put(json, [collection, key]),
    );
  }

  async delete(collection: string, key: string): Promise<void> {
    await this.runTransaction('readwrite', (store) =>
      store.delete([collection, key]),
    );
  }

  async list<T>(collection: string): Promise<T[]> {
    const values = await this.runTransaction('readonly', (store) =>
      store.getAll(IDBKeyRange.bound([collection], [collection, []])),
    );
    return values.map((json) => JSON.parse(json));
  }

  private openDatabase(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.databaseName, 1);
      let blocked = false;

      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        blocked = true;
        reject(new Error('The offline records database upgrade was blocked.'));
      };
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => database.close();
        if (blocked) {
          database.close();
          return;
        }
        resolve(database);
      };
    });
  }

  private runTransaction<T>(
    mode: IDBTransactionMode,
    operation: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const result = this.operations.then(async () => {
      const database = await this.openDatabase();

      try {
        return await new Promise<T>((resolve, reject) => {
          const transaction = database.transaction(STORE, mode);
          const request = operation(transaction.objectStore(STORE));

          transaction.oncomplete = () => resolve(request.result);
          transaction.onabort = () =>
            reject(
              transaction.error ??
                new Error('Offline storage transaction aborted.'),
            );
        });
      } finally {
        database.close();
      }
    });

    this.operations = result.catch(() => undefined);
    return result;
  }
}
