// @vitest-environment jsdom
import 'fake-indexeddb/auto';

import { QueryClient } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';

import {
  IndexedDbStorage,
  NavigatorConnectivity,
  OfflineEngine,
  TanStackOfflineAdapter,
} from '../index';

/*
 * The smallest configuration of a simple CRUD (principle 10). It does not
 * grow between phases: a change that needs another option here breaks the
 * promise that a simple application does not pay for the field profile.
 */
it('needs only a storage, connectivity, one declaration and an adapter', async () => {
  const deleteUser = vi.fn(async (id: string) => id);
  const queryClient = new QueryClient();
  const engine = new OfflineEngine({
    storage: new IndexedDbStorage({ databaseName: 'minimal-recipe' }),
    connectivity: new NavigatorConnectivity(),
  });
  const adapter = new TanStackOfflineAdapter(engine, { queryClient });
  const options = adapter.mutationOptions({
    mutationKey: ['users', 'delete'],
    mutationFn: (id: string) => deleteUser(id),
  });
  const enqueued = vi.fn();
  engine.queue.subscribe((event) => {
    if (event.type === 'enqueued') enqueued(event.command);
  });
  await engine.restore();

  const mutation = queryClient.getMutationCache().build(queryClient, options);
  await expect(mutation.execute('user-1')).resolves.toBe('user-1');

  expect(deleteUser).toHaveBeenCalledExactlyOnceWith('user-1');
  // Nothing optional reaches the stored record.
  expect(Object.keys(enqueued.mock.calls[0]![0]).sort()).toEqual([
    'attempts',
    'createdAt',
    'id',
    'payload',
    'sequence',
    'status',
    'type',
    'version',
  ]);
  expect(engine.queue.list()).toEqual([]);
  adapter.dispose();
  engine.dispose();
});
