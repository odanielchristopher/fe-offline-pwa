import {
  hashKey,
  type MutationFunction,
  type MutationKey,
  type MutationOptions,
  type QueryClient,
} from '@tanstack/react-query';

type RegisteredMutation = {
  mutationKey: MutationKey;
  mutationFn: MutationFunction<unknown, unknown>;
};

type RegistrableMutationOptions<TData, TError, TVariables, TOnMutateResult> =
  MutationOptions<TData, TError, TVariables, TOnMutateResult> & {
    mutationKey: MutationKey;
  };

/**
 * Registers canonical mutation functions required to resume persisted
 * mutations after an application restart.
 *
 * @remarks
 * TanStack Query does not serialize functions. Every offline-capable mutation
 * must therefore be registered before cache restoration. Only `mutationFn`
 * is installed as a QueryClient default; retry, callbacks and UI-specific
 * options remain owned by the consuming feature.
 *
 * @example
 * ```ts
 * const registry = new OfflineMutationRegistry()
 *   .register(createCompanyMutationOptions)
 *   .register(deleteCompanyMutationOptions);
 * ```
 */
export class OfflineMutationRegistry {
  private readonly mutations = new Map<string, RegisteredMutation>();

  /**
   * Adds or replaces a canonical mutation definition.
   *
   * @typeParam TData - Data returned by the mutation function.
   * @typeParam TError - Error produced by the mutation.
   * @typeParam TVariables - Variables accepted by the mutation function.
   * @typeParam TOnMutateResult - Context returned by `onMutate`.
   * @param options - Mutation options containing both `mutationKey` and
   * `mutationFn`.
   * @returns This registry, allowing fluent registration.
   * @throws When `mutationFn` is missing.
   */
  register<TData, TError, TVariables, TOnMutateResult>(
    options: RegistrableMutationOptions<
      TData,
      TError,
      TVariables,
      TOnMutateResult
    >,
  ): this {
    const mutationKey = options.mutationKey;
    const mutationFn = options.mutationFn;

    if (!mutationFn) {
      throw new Error(
        `Offline mutation ${JSON.stringify(mutationKey)} requires a mutationFn.`,
      );
    }

    this.mutations.set(hashKey(mutationKey), {
      mutationKey,
      mutationFn: mutationFn as MutationFunction<unknown, unknown>,
    });

    return this;
  }

  /**
   * Checks whether a canonical mutation function is registered.
   *
   * @param mutationKey - Key to compare using TanStack Query's stable hash.
   * @returns `true` when the key has a registered mutation function.
   */
  has(mutationKey: MutationKey): boolean {
    return this.mutations.has(hashKey(mutationKey));
  }

  /**
   * Installs registered functions as QueryClient mutation defaults.
   *
   * @param queryClient - QueryClient that will restore and resume mutations.
   * @returns Nothing.
   */
  registerDefaults(queryClient: QueryClient): void {
    for (const mutation of this.mutations.values()) {
      queryClient.setMutationDefaults(mutation.mutationKey, {
        mutationFn: mutation.mutationFn,
      });
    }
  }
}
