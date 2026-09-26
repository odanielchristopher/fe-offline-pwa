import { createCompanyMutationOptions } from '@modules/Companies/hooks/use-create-company';
import { deleteCompanyMutationOptions } from '@modules/Companies/hooks/use-delete-company';
import { updateCompanyMutationOptions } from '@modules/Companies/hooks/use-update-company';
import {
  IndexedDbPersister,
  OfflineMutationRegistry,
  OfflineQueryClient,
} from '@shared/offline';

export const OFFLINE_CACHE_VERSION = '1';

const mutationRegistry = new OfflineMutationRegistry()
  .register(createCompanyMutationOptions)
  .register(updateCompanyMutationOptions)
  .register(deleteCompanyMutationOptions);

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
  },
  sync: {
    mode: 'manual',
  },
});

export const queryClient = offlineQueryClient.queryClient;
