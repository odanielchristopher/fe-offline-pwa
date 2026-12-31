import type { MutationMeta, QueryClient } from '@tanstack/react-query';
import { AxiosError, isAxiosError } from 'axios';

import { createCompanyMutationOptions } from '@modules/Companies/hooks/use-create-company';
import { deleteCompanyMutationOptions } from '@modules/Companies/hooks/use-delete-company';
import { updateCompanyMutationOptions } from '@modules/Companies/hooks/use-update-company';
import { env } from '@shared/config/env';
import { QueryKeys } from '@shared/config/query-keys';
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
import { OfflineInspector, SyncPause } from '@shared/offline/devtools';

import { OwnerChangePrompt } from './owner-change-prompt';
import { TechnicianSession } from './technician-session';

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
        query.meta?.dependsOn?.some((entity) => invalidates.includes(entity)) ??
        false,
    });
  }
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
      if (
        !tanStackOfflineAdapter.isLocalConfirmation(mutation.options.mutationFn)
      ) {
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

export const commandPause = import.meta.env.DEV ? new SyncPause() : undefined;

export const ownerChangePrompt = new OwnerChangePrompt();

/**
 * Data read by the previous technician must not reach the next one. The
 * package keeps the read cache per owner only in Phase 8, so the application
 * resets it, except for the technician list the sign-in needs.
 */
function resetReadCache(): void {
  const [technicians] = QueryKeys.TECHNICIANS();
  void queryClient.resetQueries({
    predicate: ({ queryKey }) => queryKey[0] !== technicians,
  });
}

/**
 * Body of the 409 the demo API sends while another attempt with the same
 * `Idempotency-Key` is still running (server/api.ts).
 */
function isIdempotencyInProgress(data: unknown): boolean {
  return (
    typeof data === 'object' &&
    data !== null &&
    'error' in data &&
    data.error === 'idempotency-key-in-progress'
  );
}

export const offlineEngine = new OfflineEngine({
  storage: new IndexedDbStorage({
    databaseName: 'sistema-fidelizacao-commands',
  }),
  connectivity,
  sync: { mode: 'manual', order: 'lanes', pause: commandPause },
  // Each technician has their own queue. With pending writes from the
  // previous technician, the person decides between keeping and erasing them.
  owner: {
    onChange: async (change) => {
      const action =
        change.pendingCount > 0
          ? await ownerChangePrompt.request(change)
          : 'keep';
      resetReadCache();
      return action;
    },
  },
  classifyError: (error) => {
    if (!isAxiosError(error)) {
      return connectivity.isOnline() ? 'permanent' : 'network';
    }
    const status = error.response?.status;
    if (!status) {
      const transportCodes: readonly string[] = [
        AxiosError.ERR_NETWORK,
        AxiosError.ECONNABORTED,
        AxiosError.ETIMEDOUT,
      ];
      return !connectivity.isOnline() ||
        transportCodes.some((code) => code === error.code)
        ? 'network'
        : 'permanent';
    }
    if (status === 409) {
      // The API is still running another attempt with the same key.
      return isIdempotencyInProgress(error.response?.data)
        ? 'transient'
        : 'conflict';
    }
    if (status === 400 || status === 422) {
      return 'validation';
    }
    return status === 408 || status === 429 || status >= 500
      ? 'transient'
      : 'permanent';
  },
  onTerminalFailure: ({ kind, awaited, command }) =>
    kind === 'validation' && awaited && command.attempts === 1
      ? 'remove'
      : 'retain',
});

export const offlineInspector = commandPause
  ? new OfflineInspector(offlineEngine, {
      pause: commandPause,
      minimumDurability: 'persistent',
    })
  : undefined;

offlineInspector?.start();

export const tanStackOfflineAdapter = new TanStackOfflineAdapter(
  offlineEngine,
  {
    queryClient,
    onBackgroundSuccess: (definition, _result, client) =>
      invalidateEntities(definition.meta, client),
  },
);

export const technicianSession = new TechnicianSession(
  offlineEngine,
  window.localStorage,
  'offline-pwa/technician',
);

export async function restoreOfflineState(): Promise<void> {
  await Promise.all([
    offlineQueryClient.onRestoreSuccess(),
    offlineEngine.restore(),
  ]);
  await technicianSession.restore();
}
