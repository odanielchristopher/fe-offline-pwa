import 'fake-indexeddb/auto';

import { mutationOptions, type MutationOptions } from '@tanstack/react-query';
import { persistQueryClientSave } from '@tanstack/react-query-persist-client';

import { IndexedDbPersister } from '../adapters/indexed-db-persister';
import type { OfflineQueryClient } from '../core/offline-query-client';

export function createPersister(throttleTime = 0) {
  return new IndexedDbPersister({
    databaseName: `offline-test-${crypto.randomUUID()}`,
    throttleTime,
  });
}

export function createMutationDefinition(
  options: Partial<MutationOptions<string, Error, string>> = {},
) {
  return mutationOptions({
    mutationKey: ['companies', 'delete'],
    mutationFn: async (id: string) => id,
    networkMode: 'online',
    meta: { offline: { discardable: true, enabled: true } },
    ...options,
  });
}

export function buildMutation(
  offlineClient: OfflineQueryClient,
  definition: ReturnType<typeof createMutationDefinition>,
  state: Partial<{
    isPaused: boolean;
    status: 'error' | 'idle' | 'pending' | 'success';
    variables: string;
  }> = {},
) {
  return offlineClient.queryClient
    .getMutationCache()
    .build(offlineClient.queryClient, definition, {
      context: undefined,
      data: undefined,
      error: null,
      failureCount: 0,
      failureReason: null,
      isPaused: state.isPaused ?? true,
      status: state.status ?? 'pending',
      variables: state.variables ?? 'company-1',
      submittedAt: Date.now(),
    });
}

export async function persistOfflineClient(
  offlineClient: OfflineQueryClient,
  persister: IndexedDbPersister,
) {
  const save = persistQueryClientSave({
    queryClient: offlineClient.queryClient,
    ...offlineClient.persistOptions,
  });

  await persister.flush();
  await save;
}
