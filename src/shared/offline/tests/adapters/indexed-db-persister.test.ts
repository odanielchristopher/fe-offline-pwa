import 'fake-indexeddb/auto';

import { describe, expect, it, vi } from 'vitest';

import { createPersister } from '../test-utils';

describe('IndexedDbPersister', () => {
  it('coalesces a burst and persists only its newest snapshot', async () => {
    const persister = createPersister(10);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    const clients = Array.from({ length: 10 }, (_, index) => ({
      timestamp: index,
      buster: '1',
      clientState: { mutations: [], queries: [] },
    }));

    await Promise.all(clients.map((client) => persister.persistClient(client)));

    expect(put).toHaveBeenCalledOnce();
    await expect(persister.restoreClient()).resolves.toEqual(clients.at(-1));

    put.mockRestore();
  });

  it('flushes a throttled write immediately', async () => {
    const persister = createPersister(60_000);
    const persistedClient = {
      timestamp: Date.now(),
      buster: '1',
      clientState: { mutations: [], queries: [] },
    };
    const pendingPersist = persister.persistClient(persistedClient);

    await persister.flush();
    await pendingPersist;

    await expect(persister.restoreClient()).resolves.toEqual(persistedClient);
  });

  it('stores, restores and removes the persisted TanStack client', async () => {
    const persister = createPersister();
    const persistedClient = {
      timestamp: Date.now(),
      buster: '1',
      clientState: { mutations: [], queries: [] },
    };

    await persister.persistClient(persistedClient);
    await expect(persister.restoreClient()).resolves.toEqual(persistedClient);

    await persister.removeClient();
    await expect(persister.restoreClient()).resolves.toBeUndefined();
  });
});
