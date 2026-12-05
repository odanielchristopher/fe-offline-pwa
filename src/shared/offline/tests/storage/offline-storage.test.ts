// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  IndexedDbStorage,
  MemoryStorage,
  WebStorage,
  type OfflineStorage,
} from '../../index';

let databaseSequence = 0;

describe.each([
  ['memory', () => new MemoryStorage()],
  [
    'web storage',
    () => new WebStorage({ storage: localStorage, namespace: 'test' }),
  ],
  [
    'IndexedDB',
    () =>
      new IndexedDbStorage({
        databaseName: `test-records-${++databaseSequence}`,
      }),
  ],
] as const)('%s storage contract', (_, createStorage) => {
  let storage: OfflineStorage;

  beforeEach(() => {
    localStorage.clear();
    storage = createStorage();
  });

  it('stores, replaces, lists and removes records within collections', async () => {
    await expect(storage.get('users', 'one')).resolves.toBeUndefined();
    await storage.set('users', 'one', { name: 'First' });
    await storage.set('users', 'two:with-colon', null);
    await storage.set('users-other', 'one', { name: 'Other' });
    await storage.set('users', 'one', { name: 'Updated' });
    await expect(storage.get('users', 'one')).resolves.toEqual({
      name: 'Updated',
    });
    await expect(storage.list('users')).resolves.toEqual(
      expect.arrayContaining([null, { name: 'Updated' }]),
    );
    await expect(storage.list('users-other')).resolves.toEqual([
      { name: 'Other' },
    ]);
    await storage.delete('users', 'one');
    await storage.delete('users', 'absent');
    await expect(storage.list('users')).resolves.toEqual([null]);
  });

  it('detaches JSON values from the caller and subsequent readers', async () => {
    const original = { nested: { count: 1 } };
    await storage.set('records', 'item', original);
    original.nested.count = 2;

    const value = await storage.get<typeof original>('records', 'item');
    expect(value).toEqual({ nested: { count: 1 } });
    if (value) {
      value.nested.count = 3;
    }
    await expect(storage.list('records')).resolves.toEqual([
      { nested: { count: 1 } },
    ]);
  });

  it('rejects values JSON cannot encode and accepts later writes', async () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    await expect(storage.set('records', 'item', circular)).rejects.toThrow(
      TypeError,
    );
    await expect(storage.set('records', 'item', undefined)).rejects.toThrow(
      TypeError,
    );
    await expect(storage.set('records', 'item', { count: 1n })).rejects.toThrow(
      TypeError,
    );
    await expect(
      storage.set('records', 'item', { nested: () => 1 }),
    ).rejects.toThrow(TypeError);
    await expect(
      storage.set('records', 'item', [Symbol('value')]),
    ).rejects.toThrow(TypeError);
    await storage.set('records', 'item', 0);
    await expect(storage.get('records', 'item')).resolves.toBe(0);
  });
});

it('uses distinct Web Storage namespaces and reports browser durability', async () => {
  const local = new WebStorage({ storage: localStorage, namespace: 'one' });
  const other = new WebStorage({ storage: localStorage, namespace: 'two' });
  const session = new WebStorage({ storage: sessionStorage, namespace: 'one' });
  await local.set('commands', 'id', 'persisted');
  await expect(other.list('commands')).resolves.toEqual([]);
  await expect(session.list('commands')).resolves.toEqual([]);
  await expect(local.list('commands:bad')).rejects.toThrow(TypeError);
  expect(local.durability).toBe('persistent');
  expect(session.durability).toBe('session');
  expect(new MemoryStorage().durability).toBe('memory');
});

it('serializes IndexedDB operations and restores records in a fresh instance', async () => {
  const options = { databaseName: 'shared-records' };
  const storage = new IndexedDbStorage(options);
  await Promise.all([
    storage.set('commands', 'one', 'initial'),
    storage.set('commands', 'one', 'updated'),
    storage.set('commands', 'two', 'removed'),
    storage.delete('commands', 'two'),
  ]);
  expect(storage.durability).toBe('persistent');
  await expect(new IndexedDbStorage(options).list('commands')).resolves.toEqual(
    ['updated'],
  );
});
