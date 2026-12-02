import type {
  Mutation,
  MutationFilters,
  MutationKey,
  Query,
  QueryClient,
  QueryClientConfig,
} from '@tanstack/react-query';
import type { PersistQueryClientProviderProps } from '@tanstack/react-query-persist-client';

import type { OfflineMutationRegistry } from './core/offline-mutation-registry';
import type { OfflinePersister } from './ports/offline-persister';

/**
 * Global query persistence policy.
 *
 * @remarks
 * A query-level `meta.offline.persist` value always takes precedence.
 */
export type PersistenceStrategy =
  /** Persist every successful query unless it opts out locally. */
  | { mode: 'all' }
  /** Persist only queries that opt in locally. */
  | { mode: 'explicit' }
  | {
      /** Evaluate persistence with a consumer-defined predicate. */
      mode: 'custom';
      shouldPersistQuery: (query: Query) => boolean;
    };

/**
 * Global offline mutation policy.
 *
 * @remarks
 * A mutation-level `meta.offline.enabled` value always takes precedence, and
 * every enabled mutation must still be registered.
 */
export type MutationOfflineStrategy =
  /** Enable every registered mutation unless it opts out locally. */
  | { mode: 'all' }
  /** Enable only registered mutations that opt in locally. */
  | { mode: 'explicit' }
  | {
      /** Evaluate registered mutations with a consumer-defined predicate. */
      mode: 'custom';
      shouldEnableMutation: (mutation: Mutation) => boolean;
    };

/** Query-cache persistence configuration. */
export type OfflinePersistenceConfig = {
  /** Global query persistence policy. Defaults to `explicit`. */
  strategy?: PersistenceStrategy;
  /** Maximum persisted-cache age and default query `gcTime`. */
  maxAge?: number;
  /** Version token used to invalidate incompatible persisted snapshots. */
  buster?: string;
};

/** Offline mutation policy configuration. */
export type OfflineMutationConfig = {
  /** Global mutation policy. Defaults to `explicit`. */
  strategy?: MutationOfflineStrategy;
  /**
   * Runs after any mutation succeeds and is awaited before the mutation
   * settles. Use it for application policies such as query invalidation; the
   * package attaches no domain meaning to mutation metadata.
   */
  onSuccess?: (
    mutation: Mutation<unknown, unknown, unknown, unknown>,
    client: QueryClient,
  ) => unknown;
};

/** Paused-mutation synchronization configuration. */
export type OfflineSyncConfig = {
  /**
   * `automatic` resumes on restoration/reconnection; `manual` requires
   * `OfflineQueryClient.sync()`.
   */
  mode?: 'automatic' | 'manual';
};

/** Initial connectivity configuration used before QueryClient mount. */
export type OfflineConnectivityConfig = {
  /** Overrides the default `navigator.onLine` lookup. */
  getInitialOnlineState?: () => boolean;
};

/** Constructor options for `OfflineQueryClient`. */
export type OfflineQueryClientOptions = {
  /** QueryClient configuration, excluding the package-owned MutationCache. */
  queryClient?: Omit<QueryClientConfig, 'mutationCache'>;
  /** Snapshot persister implementation. */
  persister: OfflinePersister;
  /** Registry of mutation functions that can be restored offline. */
  mutationRegistry?: OfflineMutationRegistry;
  /** Query persistence settings. */
  persistence?: OfflinePersistenceConfig;
  /** Offline mutation settings. */
  mutations?: OfflineMutationConfig;
  /** Synchronization settings. */
  sync?: OfflineSyncConfig;
  /** Initial connectivity settings. */
  connectivity?: OfflineConnectivityConfig;
};

/** PersistQueryClientProvider options created by `OfflineQueryClient`. */
export type OfflinePersistOptions =
  PersistQueryClientProviderProps['persistOptions'];

/** TanStack mutation filters accepted by queued-mutation APIs. */
export type QueuedMutationFilters<
  TData = unknown,
  TError = Error,
  TVariables = unknown,
  TOnMutateResult = unknown,
> = Omit<MutationFilters<TData, TError, TVariables, TOnMutateResult>, 'status'>;

/** Stable, serializable reference returned by queue operations. */
export type QueuedMutationReference<TVariables = unknown> = {
  /** Key of the mutation. */
  mutationKey: MutationKey | undefined;
  /** Variables captured at submission time. */
  variables: TVariables | undefined;
  /** TanStack submission timestamp. */
  submittedAt: number;
};

/** Reason a matching mutation was not safe to discard. */
export type DiscardQueuedMutationReason =
  'already-running' | 'not-discardable' | 'not-offline-enabled' | 'not-paused';

/** A discarded-mutation candidate rejected by package safety rules. */
export type DiscardQueuedMutationRejection<TVariables = unknown> = {
  /** Reference to the rejected candidate. */
  mutation: QueuedMutationReference<TVariables>;
  /** Safety rule that prevented removal. */
  reason: DiscardQueuedMutationReason;
};

/** Result returned by `OfflineQueryClient.discardQueuedMutations()`. */
export type DiscardQueuedMutationsResult<TVariables = unknown> = {
  /** Mutations removed from memory and the next persisted snapshot. */
  discarded: Array<QueuedMutationReference<TVariables>>;
  /** Matching mutations preserved by package safety rules. */
  rejected: Array<DiscardQueuedMutationRejection<TVariables>>;
};

/**
 * `meta` keys read by the package on queries. Merge into the application's
 * `Register['queryMeta']` so the keys are typed.
 */
export type OfflineQueryMeta = {
  offline?: {
    /** Overrides the package-wide query persistence strategy. */
    persist?: boolean;
  };
};

/**
 * `meta` keys read by the package on mutations. Merge into the application's
 * `Register['mutationMeta']` so the keys are typed.
 */
export type OfflineMutationMeta = {
  offline?: {
    /** Allows a paused mutation to be removed by explicit user action. */
    discardable?: boolean;
    /** Overrides the package-wide offline mutation strategy. */
    enabled?: boolean;
  };
};
