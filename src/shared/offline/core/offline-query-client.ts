import {
  defaultShouldDehydrateMutation,
  MutationCache,
  onlineManager,
  QueryClient,
  type Mutation,
  type MutationKey,
  type Query,
} from '@tanstack/react-query';
import { persistQueryClientSave } from '@tanstack/react-query-persist-client';

import type { OfflinePersister } from '../ports/offline-persister';
import type {
  DiscardQueuedMutationReason,
  DiscardQueuedMutationsResult,
  MutationOfflineStrategy,
  OfflinePersistOptions,
  OfflineQueryClientOptions,
  PersistenceStrategy,
  QueuedMutationFilters,
  QueuedMutationReference,
} from '../types';

const DEFAULT_CACHE_AGE = 1000 * 60 * 60 * 24;

/**
 * Composition root for TanStack Query persistence, offline mutations and
 * synchronization.
 *
 * @remarks
 * The class deliberately delegates cache state, retry state and paused
 * mutations to TanStack Query. It adds policy, durable persistence and
 * serialization between synchronization and queue-discard operations.
 *
 * Pass {@link OfflineQueryClient.persistOptions} unchanged to
 * `PersistQueryClientProvider`, and call
 * {@link OfflineQueryClient.onRestoreSuccess} from the provider's `onSuccess`
 * callback.
 *
 * @example
 * ```tsx
 * const offlineClient = new OfflineQueryClient({
 *   persister: new IndexedDbPersister({
 *     databaseName: 'customer-portal',
 *   }),
 *   mutationRegistry,
 *   persistence: { strategy: { mode: 'explicit' }, buster: '1' },
 *   mutations: { strategy: { mode: 'explicit' } },
 *   sync: { mode: 'manual' },
 * });
 *
 * <PersistQueryClientProvider
 *   client={offlineClient.queryClient}
 *   persistOptions={offlineClient.persistOptions}
 *   onSuccess={() => offlineClient.onRestoreSuccess()}
 * />
 * ```
 */
export class OfflineQueryClient {
  /** QueryClient configured and owned by this offline composition root. */
  readonly queryClient: QueryClient;

  /**
   * Options to pass unchanged to TanStack Query's
   * `PersistQueryClientProvider`.
   */
  readonly persistOptions: OfflinePersistOptions;

  private readonly mutationRegistry;
  private readonly persister: OfflinePersister;
  private readonly persistenceStrategy: PersistenceStrategy;
  private readonly mutationStrategy: MutationOfflineStrategy;

  /** Configured synchronization mode. Defaults to `automatic`. */
  readonly syncMode: 'automatic' | 'manual';
  private readonly nativeResumePausedMutations: () => Promise<unknown>;
  private mutationOperationQueue: Promise<void> = Promise.resolve();

  /**
   * Creates and configures the package QueryClient.
   *
   * @param options - QueryClient, persistence, mutation, synchronization and
   * connectivity configuration.
   *
   * @remarks
   * The initial online state is set before the QueryClient is mounted to avoid
   * replaying restored mutations during an offline boot. In manual mode,
   * TanStack Query's implicit reconnect/focus replay entry point is blocked;
   * explicit {@link OfflineQueryClient.sync} calls still use the original
   * TanStack implementation.
   */
  constructor(options: OfflineQueryClientOptions) {
    this.mutationRegistry = options.mutationRegistry;
    this.persister = options.persister;
    this.persistenceStrategy = options.persistence?.strategy ?? {
      mode: 'explicit',
    };
    this.mutationStrategy = options.mutations?.strategy ?? {
      mode: 'explicit',
    };
    this.syncMode = options.sync?.mode ?? 'automatic';

    this.initializeOnlineState(options.connectivity?.getInitialOnlineState);

    const configuredDefaults = options.queryClient?.defaultOptions;

    this.queryClient = new QueryClient({
      ...options.queryClient,
      defaultOptions: {
        ...configuredDefaults,
        queries: {
          ...configuredDefaults?.queries,
          gcTime:
            configuredDefaults?.queries?.gcTime ??
            options.persistence?.maxAge ??
            DEFAULT_CACHE_AGE,
        },
      },
      mutationCache: this.createMutationCache(),
    });

    this.nativeResumePausedMutations =
      this.queryClient.resumePausedMutations.bind(this.queryClient);

    if (this.syncMode === 'manual') {
      // QueryClient resumes paused mutations on focus and reconnect. In manual
      // mode those implicit entry points must be blocked; sync() still calls
      // the original TanStack operation explicitly.
      this.queryClient.resumePausedMutations = async () => undefined;
    } else {
      this.queryClient.resumePausedMutations = () =>
        this.runMutationOperation(() => this.nativeResumePausedMutations());
    }

    this.mutationRegistry?.registerDefaults(this.queryClient);

    this.persistOptions = {
      persister: options.persister,
      ...(options.persistence?.buster === undefined
        ? {}
        : { buster: options.persistence.buster }),
      ...(options.persistence?.maxAge === undefined
        ? {}
        : { maxAge: options.persistence.maxAge }),
      dehydrateOptions: {
        shouldDehydrateQuery: (query) => this.shouldPersistQuery(query),
        shouldDehydrateMutation: (mutation) =>
          this.shouldPersistMutation(mutation),
      },
    };
  }

  /**
   * Completes package initialization after persisted state is restored.
   *
   * @returns A promise that resolves after automatic synchronization finishes,
   * or immediately when the client uses manual synchronization.
   *
   * @remarks
   * Use this method as the `PersistQueryClientProvider.onSuccess` callback.
   */
  async onRestoreSuccess(): Promise<void> {
    if (this.syncMode === 'automatic') {
      await this.sync();
    }
  }

  /**
   * Explicitly resumes paused mutations.
   *
   * @returns A promise that resolves after TanStack Query finishes attempting
   * to resume the current paused mutations.
   *
   * @remarks
   * Synchronization and queue discard operations are serialized. Calling this
   * method does not make an unavailable API healthy and does not reinterpret
   * HTTP failures as offline state.
   */
  async sync(): Promise<void> {
    await this.runMutationOperation(() => this.nativeResumePausedMutations());
  }

  /**
   * Removes matching queued mutations that explicitly allow discard.
   *
   * @typeParam TData - Data returned by matching mutations.
   * @typeParam TError - Error produced by matching mutations.
   * @typeParam TVariables - Variables stored by matching mutations.
   * @typeParam TOnMutateResult - Context returned by matching `onMutate`
   * callbacks.
   * @param filters - Mutation key, exact-match and/or predicate filters. Status
   * is controlled by the package and cannot be supplied.
   * @returns The discarded mutation references and each rejected candidate with
   * its reason.
   *
   * @remarks
   * A mutation is discarded only when it is pending, paused, registered,
   * enabled by the offline policy and declares
   * `meta.offline.discardable: true`.
   *
   * Removing a mutation does not execute rollback or mutation callbacks. It
   * also does not settle a pending promise previously returned by
   * `mutateAsync()`. Prefer `mutate()` for operations the user may discard.
   *
   * When at least one mutation is removed, the resulting snapshot is flushed
   * to persistence before this method resolves.
   *
   * @example
   * ```ts
   * const result = await offlineClient.discardQueuedMutations({
   *   exact: true,
   *   mutationKey: ['companies', 'delete'],
   *   predicate: (mutation) => mutation.state.variables === companyId,
   * });
   * ```
   */
  async discardQueuedMutations<
    TData = unknown,
    TError = Error,
    TVariables = unknown,
    TOnMutateResult = unknown,
  >(
    filters: QueuedMutationFilters<
      TData,
      TError,
      TVariables,
      TOnMutateResult
    > = {},
  ): Promise<DiscardQueuedMutationsResult<TVariables>> {
    return this.runMutationOperation(async () => {
      const mutationCache = this.queryClient.getMutationCache();
      const { predicate, ...cacheFilters } = filters;
      const mutations = mutationCache.findAll({
        ...cacheFilters,
        predicate: predicate
          ? (mutation) =>
              predicate(
                mutation as unknown as Mutation<
                  TData,
                  TError,
                  TVariables,
                  TOnMutateResult
                >,
              )
          : undefined,
      });
      const result: DiscardQueuedMutationsResult<TVariables> = {
        discarded: [],
        rejected: [],
      };

      mutations.forEach((mutation) => {
        const reference = this.toMutationReference<TVariables>(mutation);
        const reason = this.getDiscardRejectionReason(mutation);

        if (reason) {
          result.rejected.push({ mutation: reference, reason });
          return;
        }

        mutationCache.remove(mutation);
        result.discarded.push(reference);
      });

      if (result.discarded.length > 0) {
        await this.persistCurrentClient();
      }

      return result;
    });
  }

  /**
   * Evaluates the effective offline policy for a mutation.
   *
   * @typeParam TData - Mutation result data.
   * @typeParam TError - Mutation error.
   * @typeParam TVariables - Mutation variables.
   * @typeParam TOnMutateResult - Mutation context.
   * @param mutation - Mutation instance to evaluate.
   * @returns `true` when the mutation is registered and enabled by local or
   * global policy.
   *
   * @remarks
   * `meta.offline.enabled` takes precedence over the configured global
   * strategy. Unregistered mutations always return `false`.
   */
  isMutationOfflineEnabled<TData, TError, TVariables, TOnMutateResult>(
    mutation: Mutation<TData, TError, TVariables, TOnMutateResult>,
  ): boolean {
    const mutationKey = mutation.options.mutationKey;

    if (!mutationKey || !this.mutationRegistry?.has(mutationKey)) {
      return false;
    }

    const localPreference = mutation.meta?.offline?.enabled;

    if (localPreference !== undefined) {
      return localPreference;
    }

    switch (this.mutationStrategy.mode) {
      case 'all':
        return true;
      case 'explicit':
        return false;
      case 'custom':
        return this.mutationStrategy.shouldEnableMutation(
          mutation as unknown as Mutation,
        );
    }
  }

  private initializeOnlineState(getInitialOnlineState?: () => boolean): void {
    if (getInitialOnlineState) {
      onlineManager.setOnline(getInitialOnlineState());
      return;
    }

    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.onLine === 'boolean'
    ) {
      onlineManager.setOnline(navigator.onLine);
    }
  }

  private getDiscardRejectionReason(
    mutation: Mutation,
  ): DiscardQueuedMutationReason | undefined {
    if (mutation.state.status === 'pending' && !mutation.state.isPaused) {
      return 'already-running';
    }

    if (mutation.state.status !== 'pending' || !mutation.state.isPaused) {
      return 'not-paused';
    }

    if (!this.isMutationOfflineEnabled(mutation)) {
      return 'not-offline-enabled';
    }

    if (mutation.meta?.offline?.discardable !== true) {
      return 'not-discardable';
    }
  }

  private toMutationReference<TVariables>(
    mutation: Mutation,
  ): QueuedMutationReference<TVariables> {
    return {
      mutationKey: mutation.options.mutationKey,
      variables: mutation.state.variables as TVariables | undefined,
      submittedAt: mutation.state.submittedAt,
    };
  }

  private async persistCurrentClient(): Promise<void> {
    const save = persistQueryClientSave({
      queryClient: this.queryClient,
      ...this.persistOptions,
    });

    await this.persister.flush();
    await save;
  }

  private runMutationOperation<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.mutationOperationQueue
      .catch(() => undefined)
      .then(operation);

    this.mutationOperationQueue = result.then(
      () => undefined,
      () => undefined,
    );

    return result;
  }

  private createMutationCache(): MutationCache {
    return new MutationCache({
      onMutate: (_variables, mutation) => {
        this.validateOfflineMutation(mutation);
      },
      onSuccess: async (_data, _variables, _result, mutation, context) => {
        const invalidates = mutation.meta?.invalidates;

        if (!invalidates?.length) {
          return;
        }

        await context.client.invalidateQueries({
          predicate: (query) => {
            const entities = query.meta?.entities;

            return Boolean(
              entities?.some((entity) => invalidates.includes(entity)),
            );
          },
        });
      },
    });
  }

  private shouldPersistQuery(query: Query): boolean {
    const localPreference = query.meta?.offline?.persist;

    if (localPreference !== undefined) {
      return localPreference && query.state.status === 'success';
    }

    switch (this.persistenceStrategy.mode) {
      case 'all':
        return query.state.status === 'success';
      case 'explicit':
        return false;
      case 'custom':
        return (
          query.state.status === 'success' &&
          this.persistenceStrategy.shouldPersistQuery(query)
        );
    }
  }

  private shouldPersistMutation(mutation: Mutation): boolean {
    if (!defaultShouldDehydrateMutation(mutation as Mutation)) {
      return false;
    }

    return this.isMutationOfflineEnabled(mutation);
  }

  private validateOfflineMutation(
    mutation: Mutation<unknown, unknown, unknown, unknown>,
  ): void {
    if (!import.meta.env.DEV || mutation.meta?.offline?.enabled !== true) {
      return;
    }

    const mutationKey = mutation.options.mutationKey;

    if (!mutationKey) {
      // eslint-disable-next-line no-console
      console.warn('An offline mutation requires a mutationKey.');
      return;
    }

    if (!this.isRegistered(mutationKey)) {
      // eslint-disable-next-line no-console
      console.warn(
        `Offline mutation ${JSON.stringify(mutationKey)} is not registered.`,
      );
    }
  }

  private isRegistered(mutationKey: MutationKey): boolean {
    return this.mutationRegistry?.has(mutationKey) ?? false;
  }
}
