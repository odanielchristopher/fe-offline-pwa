import type { PersistedClient } from '@tanstack/react-query-persist-client';

import { OfflinePersister } from '../ports/offline-persister';

export type IndexedDbPersisterOptions = {
  /** IndexedDB database name owned by the consuming application. */
  databaseName: string;
  /** Schema version passed to `indexedDB.open`. Defaults to `1`. */
  databaseVersion?: number;
  /** Object store used for the snapshot. Defaults to `tanstack-query`. */
  storeName?: string;
  /** Key of the single persisted snapshot. Defaults to `offline-cache`. */
  key?: IDBValidKey;
  /** Delay used to coalesce write bursts. Defaults to 1,000 milliseconds. */
  throttleTime?: number;
};

/**
 * Persists the complete TanStack Query snapshot as one IndexedDB record.
 *
 * @remarks
 * Repeated writes within `throttleTime` are coalesced and only the newest
 * snapshot is stored. IndexedDB operations are serialized to prevent an older
 * write from finishing after a newer one.
 *
 * Snapshot size and write amplification grow with the dehydrated cache. Use the
 * provided load test with representative application payloads before replacing
 * this adapter with an incremental persistence strategy.
 *
 * @example
 * ```ts
 * const persister = new IndexedDbPersister({
 *   databaseName: 'customer-portal',
 *   throttleTime: 1_000,
 * });
 * ```
 */
export class IndexedDbPersister extends OfflinePersister {
  private readonly options: IndexedDbPersisterOptions;
  private readonly databaseVersion: number;
  private readonly storeName: string;
  private readonly key: IDBValidKey;
  private readonly throttleTime: number;
  private operationQueue: Promise<void> = Promise.resolve();
  private pendingClient?: PersistedClient;
  private pendingPersist?: Promise<void>;
  private pendingPersistTimer?: ReturnType<typeof setTimeout>;
  private resolvePendingPersist?: () => void;
  private rejectPendingPersist?: (reason?: unknown) => void;

  /**
   * Creates an IndexedDB snapshot persister.
   *
   * @param options - Database, object store, key and throttling configuration.
   */
  constructor(options: IndexedDbPersisterOptions) {
    super();
    this.options = options;
    this.databaseVersion = options.databaseVersion ?? 1;
    this.storeName = options.storeName ?? 'tanstack-query';
    this.key = options.key ?? 'offline-cache';
    this.throttleTime = Math.max(0, options.throttleTime ?? 1000);
  }

  /**
   * Schedules a snapshot write, replacing any snapshot waiting in the current
   * throttle window.
   *
   * @param client - Dehydrated TanStack Query client.
   * @returns A shared promise that resolves when the coalesced write finishes.
   */
  persistClient(client: PersistedClient): Promise<void> {
    this.pendingClient = client;

    if (!this.pendingPersist) {
      this.pendingPersist = new Promise<void>((resolve, reject) => {
        this.resolvePendingPersist = resolve;
        this.rejectPendingPersist = reject;
      });
      this.pendingPersistTimer = setTimeout(() => {
        void this.flushPendingPersist();
      }, this.throttleTime);
    }

    return this.pendingPersist;
  }

  /**
   * Bypasses the remaining throttle delay and waits for all writes.
   *
   * @returns A promise that resolves when IndexedDB contains the newest
   * scheduled snapshot.
   * @throws The IndexedDB error produced by a failed write.
   */
  async flush(): Promise<void> {
    const pendingPersist = this.pendingPersist;

    await this.flushPendingPersist();
    await pendingPersist;
    await this.operationQueue;
  }

  private async writeClient(client: PersistedClient): Promise<void> {
    const database = await this.openDatabase();

    try {
      await this.runTransaction(database, 'readwrite', (store) => {
        store.put(client, this.key);
      });
    } finally {
      database.close();
    }
  }

  /**
   * Reads the persisted snapshot after flushing local pending writes.
   *
   * @returns The persisted client, or `undefined` when the configured key does
   * not exist.
   * @throws When the database or read transaction cannot be completed.
   */
  async restoreClient(): Promise<PersistedClient | undefined> {
    await this.flush();

    const database = await this.openDatabase();

    try {
      return await new Promise<PersistedClient | undefined>(
        (resolve, reject) => {
          const transaction = database.transaction(this.storeName, 'readonly');
          const request = transaction.objectStore(this.storeName).get(this.key);

          request.onsuccess = () => {
            resolve(request.result as PersistedClient | undefined);
          };
          request.onerror = () => {
            reject(
              request.error ?? new Error('Unable to read the offline cache.'),
            );
          };
        },
      );
    } finally {
      database.close();
    }
  }

  /**
   * Deletes the configured snapshot key after flushing pending writes.
   *
   * @returns A promise that resolves after the delete transaction commits.
   * @throws When the database or delete transaction cannot be completed.
   */
  async removeClient(): Promise<void> {
    await this.flush();

    return this.enqueueOperation(async () => {
      const database = await this.openDatabase();

      try {
        await this.runTransaction(database, 'readwrite', (store) => {
          store.delete(this.key);
        });
      } finally {
        database.close();
      }
    });
  }

  private async flushPendingPersist(): Promise<void> {
    if (!this.pendingPersist || !this.pendingClient) {
      return;
    }

    if (this.pendingPersistTimer) {
      clearTimeout(this.pendingPersistTimer);
    }

    const client = this.pendingClient;
    const resolve = this.resolvePendingPersist;
    const reject = this.rejectPendingPersist;

    this.pendingClient = undefined;
    this.pendingPersist = undefined;
    this.pendingPersistTimer = undefined;
    this.resolvePendingPersist = undefined;
    this.rejectPendingPersist = undefined;

    try {
      await this.enqueueOperation(() => this.writeClient(client));
      resolve?.();
    } catch (error) {
      reject?.(error);
    }
  }

  private enqueueOperation(operation: () => Promise<void>): Promise<void> {
    const result = this.operationQueue.catch(() => undefined).then(operation);

    this.operationQueue = result;

    return result;
  }

  private openDatabase(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(
        this.options.databaseName,
        this.databaseVersion,
      );

      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(this.storeName)) {
          request.result.createObjectStore(this.storeName);
        }
      };
      request.onsuccess = () => {
        resolve(request.result);
      };
      request.onerror = () => {
        reject(request.error ?? new Error('Unable to open the offline cache.'));
      };
      request.onblocked = () => {
        reject(new Error('The offline cache database upgrade was blocked.'));
      };
    });
  }

  private runTransaction(
    database: IDBDatabase,
    mode: IDBTransactionMode,
    operation: (store: IDBObjectStore) => void,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(this.storeName, mode);

      transaction.oncomplete = () => {
        resolve();
      };
      transaction.onerror = () => {
        reject(
          transaction.error ?? new Error('The offline cache operation failed.'),
        );
      };
      transaction.onabort = () => {
        reject(
          transaction.error ??
            new Error('The offline cache operation aborted.'),
        );
      };

      operation(transaction.objectStore(this.storeName));
    });
  }
}
