import {
  useMutationState,
  type Mutation,
  type MutationKey,
  type MutationMeta,
} from '@tanstack/react-query';

import type { OfflineQueryClient } from '../core/offline-query-client';
import type { QueuedMutationFilters } from '../types';

export type { QueuedMutationFilters } from '../types';

/**
 * Serializable projection of a queued mutation exposed to React consumers.
 *
 * @typeParam TVariables - Type of the mutation variables.
 */
export type QueuedMutation<TVariables = unknown> = {
  /** Mutation key used for filtering and identification. */
  mutationKey: MutationKey | undefined;
  /** Variables captured when the mutation was submitted. */
  variables: TVariables | undefined;
  /** Submission timestamp maintained by TanStack Query. */
  submittedAt: number;
  /** Consumer-defined TanStack mutation metadata. */
  meta: MutationMeta | undefined;
};

/**
 * Determines whether a mutation belongs to the package offline queue.
 *
 * @typeParam TData - Mutation result data.
 * @typeParam TError - Mutation error.
 * @typeParam TVariables - Mutation variables.
 * @typeParam TOnMutateResult - Mutation context.
 * @param offlineQueryClient - Package client used to evaluate offline policy.
 * @param mutation - Mutation instance to classify.
 * @returns `true` only for pending, paused and offline-enabled mutations.
 */
export function isQueuedMutation<
  TData = unknown,
  TError = Error,
  TVariables = unknown,
  TOnMutateResult = unknown,
>(
  offlineQueryClient: OfflineQueryClient,
  mutation: Mutation<TData, TError, TVariables, TOnMutateResult>,
): boolean {
  return (
    mutation.state.status === 'pending' &&
    mutation.state.isPaused &&
    offlineQueryClient.isMutationOfflineEnabled(mutation)
  );
}

/**
 * Subscribes to queued mutations matching optional TanStack filters.
 *
 * @typeParam TData - Data returned by matching mutations.
 * @typeParam TError - Error produced by matching mutations.
 * @typeParam TVariables - Variables stored by matching mutations.
 * @typeParam TOnMutateResult - Context returned by matching `onMutate`
 * callbacks.
 * @param offlineQueryClient - Package client whose MutationCache is observed.
 * @param filters - Optional key, exact and predicate filters. Queue status is
 * controlled internally.
 * @returns Reactive serializable references for the matching queued mutations.
 *
 * @example
 * ```tsx
 * const queuedDeletes = useQueuedMutations<unknown, Error, string>(
 *   offlineClient,
 *   {
 *     exact: true,
 *     mutationKey: ['companies', 'delete'],
 *   },
 * );
 * ```
 */
export function useQueuedMutations<
  TData = unknown,
  TError = Error,
  TVariables = unknown,
  TOnMutateResult = unknown,
>(
  offlineQueryClient: OfflineQueryClient,
  filters: QueuedMutationFilters<
    TData,
    TError,
    TVariables,
    TOnMutateResult
  > = {},
): Array<QueuedMutation<TVariables>> {
  const { predicate, ...cacheFilters } = filters;

  return useMutationState<QueuedMutation<TVariables>>(
    {
      filters: {
        ...cacheFilters,
        status: 'pending',
        predicate: (mutation) =>
          isQueuedMutation(offlineQueryClient, mutation) &&
          (predicate?.(
            mutation as unknown as Mutation<
              TData,
              TError,
              TVariables,
              TOnMutateResult
            >,
          ) ??
            true),
      },
      select: (mutation) => ({
        mutationKey: mutation.options.mutationKey,
        variables: mutation.state.variables as TVariables | undefined,
        submittedAt: mutation.state.submittedAt,
        meta: mutation.meta,
      }),
    },
    offlineQueryClient.queryClient,
  );
}

/**
 * Subscribes to whether at least one queued mutation matches the filters.
 *
 * @typeParam TData - Data returned by matching mutations.
 * @typeParam TError - Error produced by matching mutations.
 * @typeParam TVariables - Variables stored by matching mutations.
 * @typeParam TOnMutateResult - Context returned by matching `onMutate`
 * callbacks.
 * @param offlineQueryClient - Package client whose MutationCache is observed.
 * @param filters - Optional key, exact and predicate filters.
 * @returns `true` while one or more matching mutations are queued.
 *
 * @example
 * ```tsx
 * const deletionQueued = useIsMutationQueued(offlineClient, {
 *   mutationKey: ['companies', 'delete'],
 *   predicate: (mutation) => mutation.state.variables === companyId,
 * });
 * ```
 */
export function useIsMutationQueued<
  TData = unknown,
  TError = Error,
  TVariables = unknown,
  TOnMutateResult = unknown,
>(
  offlineQueryClient: OfflineQueryClient,
  filters: QueuedMutationFilters<
    TData,
    TError,
    TVariables,
    TOnMutateResult
  > = {},
): boolean {
  return useQueuedMutations(offlineQueryClient, filters).length > 0;
}
