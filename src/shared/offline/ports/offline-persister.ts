import type {
  PersistedClient,
  Persister,
} from '@tanstack/react-query-persist-client';

/**
 * Persistence port used by {@link OfflineQueryClient}.
 *
 * @remarks
 * Implementations store the complete TanStack Query dehydrated client. They
 * must preserve write ordering and expose {@link OfflinePersister.flush} so
 * destructive queue operations can be made durable before returning.
 *
 * This contract extends TanStack Query's public `Persister` contract with the
 * durability barrier required by this package.
 */
export abstract class OfflinePersister implements Persister {
  /**
   * Schedules a dehydrated client snapshot for persistence.
   *
   * @param client - Snapshot produced by TanStack Query.
   * @returns A promise that resolves after that snapshot, or a newer snapshot
   * that superseded it, has been persisted.
   */
  abstract persistClient(client: PersistedClient): Promise<void>;

  /**
   * Forces pending writes to complete.
   *
   * @returns A promise that resolves when there are no scheduled or active
   * persistence operations.
   * @throws The storage error that prevented a pending write from completing.
   */
  abstract flush(): Promise<void>;

  /**
   * Restores the latest persisted snapshot.
   *
   * @returns The persisted client, or `undefined` when no snapshot exists.
   * @throws The storage error that prevented the snapshot from being read.
   */
  abstract restoreClient(): Promise<PersistedClient | undefined>;

  /**
   * Removes the persisted snapshot.
   *
   * @returns A promise that resolves after the snapshot has been removed.
   * @throws The storage error that prevented the snapshot from being removed.
   */
  abstract removeClient(): Promise<void>;
}
