import { createCompanyMutationOptions } from '@modules/Companies/hooks/use-create-company';
import { deleteCompanyMutationOptions } from '@modules/Companies/hooks/use-delete-company';
import { updateCompanyMutationOptions } from '@modules/Companies/hooks/use-update-company';
import { createUserMutationOptions } from '@modules/Users/hooks/use-create-user';
import { deleteUserMutationOptions } from '@modules/Users/hooks/use-delete-user';
import { updateUserMutationOptions } from '@modules/Users/hooks/use-update-user';
import {
  IndexedDbPersister,
  OfflineMutationRegistry,
  OfflineQueryClient,
} from '@shared/offline';

export const OFFLINE_CACHE_VERSION = '1';

const mutationRegistry = new OfflineMutationRegistry()
  .register(createCompanyMutationOptions)
  .register(updateCompanyMutationOptions)
  .register(deleteCompanyMutationOptions)
  .register(createUserMutationOptions)
  .register(updateUserMutationOptions)
  .register(deleteUserMutationOptions);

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
    // Application policy: invalidate queries that declare an entity listed in
    // the mutation's `meta.invalidates`.
    onSuccess: async (mutation, client) => {
      const invalidates = mutation.meta?.invalidates;

      if (!invalidates?.length) {
        return;
      }

      await client.invalidateQueries({
        predicate: (query) =>
          Boolean(
            query.meta?.entities?.some((entity) =>
              invalidates.includes(entity),
            ),
          ),
      });
    },
  },
  sync: {
    mode: 'manual',
  },
});

export const queryClient = offlineQueryClient.queryClient;
