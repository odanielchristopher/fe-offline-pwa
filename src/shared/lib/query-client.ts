import type {
  MutationFunctionContext,
  MutationMeta,
  QueryClient,
} from '@tanstack/react-query';
import { AxiosError, isAxiosError } from 'axios';

import { createCompanyMutationOptions } from '@modules/Companies/hooks/use-create-company';
import { deleteCompanyMutationOptions } from '@modules/Companies/hooks/use-delete-company';
import { updateCompanyMutationOptions } from '@modules/Companies/hooks/use-update-company';
import { env } from '@shared/config/env';
import {
  HealthCheckConnectivity,
  IndexedDbPersister,
  IndexedDbStorage,
  OfflineEngine,
  OfflineMutationRegistry,
  OfflineQueryClient,
  TanStackConnectivityBridge,
  TanStackOfflineAdapter,
} from '@shared/offline';

export const OFFLINE_CACHE_VERSION = '1';

const mutationRegistry = new OfflineMutationRegistry()
  .register(createCompanyMutationOptions)
  .register(updateCompanyMutationOptions)
  .register(deleteCompanyMutationOptions);

async function invalidateEntities(
  meta: MutationMeta | undefined,
  client: QueryClient,
) {
  const invalidates = meta?.invalidates;
  if (invalidates?.length) {
    await client.invalidateQueries({
      predicate: (query) =>
        query.meta?.entities?.some((entity) => invalidates.includes(entity)) ??
        false,
    });
  }
}

export function onServerMutationSuccess(
  _data: unknown,
  _variables: unknown,
  _onMutateResult: unknown,
  { meta, client }: MutationFunctionContext,
) {
  return invalidateEntities(meta, client);
}

export const offlineQueryClient = new OfflineQueryClient({
  queryClient: {
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
      },
    },
  },
  persister: new IndexedDbPersister({
    databaseName: 'sistema-fidelizacao',
  }),
  mutationRegistry,
  persistence: {
    strategy: { mode: 'explicit' },
    buster: OFFLINE_CACHE_VERSION,
  },
  mutations: {
    strategy: { mode: 'explicit' },
    onSuccess: (mutation, client) => {
      if (mutation.meta?.offline?.enabled) {
        return invalidateEntities(mutation.meta, client);
      }
    },
  },
  sync: {
    mode: 'manual',
  },
});

export const queryClient = offlineQueryClient.queryClient;

// json-server has no health endpoint, so a one-item page verifies API reachability.
export const connectivity = new HealthCheckConnectivity({
  url: new URL('/companies?_page=1&_per_page=1', env.VITE_API_URL),
});

new TanStackConnectivityBridge(connectivity).connect();

export const offlineEngine = new OfflineEngine({
  storage: new IndexedDbStorage({
    databaseName: 'sistema-fidelizacao-commands',
  }),
  connectivity,
  sync: { mode: 'manual' },
  isNetworkError: (error) =>
    isAxiosError(error) &&
    !error.response &&
    [
      AxiosError.ERR_NETWORK,
      AxiosError.ECONNABORTED,
      AxiosError.ETIMEDOUT,
    ].some((code) => code === error.code),
});

export const tanStackOfflineAdapter = new TanStackOfflineAdapter(
  offlineEngine,
  {
    queryClient,
    onBackgroundSuccess: (definition, _result, client) =>
      invalidateEntities(definition.meta, client),
  },
);

export async function restoreOfflineState(): Promise<void> {
  await Promise.all([
    offlineQueryClient.onRestoreSuccess(),
    offlineEngine.restore(),
  ]);
}
