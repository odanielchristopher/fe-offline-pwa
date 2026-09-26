import { mutationOptions } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { OfflineMutationRegistry } from '../../core/offline-mutation-registry';
import { OfflineQueryClient } from '../../core/offline-query-client';
import { createPersister } from '../test-utils';

describe('OfflineMutationRegistry', () => {
  it('registers only the canonical mutation function as a QueryClient default', () => {
    const definition = mutationOptions({
      mutationKey: ['companies', 'update'],
      mutationFn: async (name: string) => name.toUpperCase(),
      retry: 3,
    });
    const registry = new OfflineMutationRegistry().register(definition);
    const offlineClient = new OfflineQueryClient({
      persister: createPersister(),
      mutationRegistry: registry,
    });
    const defaults = offlineClient.queryClient.getMutationDefaults(
      definition.mutationKey,
    );

    expect(defaults.mutationFn).toBe(definition.mutationFn);
    expect(defaults.retry).toBeUndefined();
  });
});
