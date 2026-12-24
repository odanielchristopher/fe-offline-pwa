import { describe, expect, it } from 'vitest';

import type { Command } from '../../commands/command';
import { CommandStore } from '../../commands/command-store';
import { MemoryStorage } from '../../storage/memory-storage';

function command(id: string, sequence: number): Command {
  return {
    id,
    type: 'save',
    payload: null,
    status: 'pending',
    attempts: 0,
    createdAt: 0,
    sequence,
  };
}

describe('CommandStore', () => {
  it('lists the current collection in sequence order', async () => {
    const store = new CommandStore(new MemoryStorage(), 'commands');
    await store.set(command('b', 2));
    await store.set(command('a', 1));

    expect((await store.list()).map(({ id }) => id)).toEqual(['a', 'b']);
    expect(await store.get('a')).toEqual(command('a', 1));
  });

  it('reads nothing and refuses writes without a collection', async () => {
    const store = new CommandStore(new MemoryStorage(), null);

    expect(await store.list()).toEqual([]);
    expect(await store.get('a')).toBeUndefined();
    expect(() => store.current()).toThrow('has no collection');
    await expect(store.set(command('a', 1))).rejects.toThrow(
      'has no collection',
    );
  });

  it('counts and clears any collection', async () => {
    const storage = new MemoryStorage();
    const store = new CommandStore(storage, 'commands:a');
    await store.set(command('x', 1));
    store.use('commands:b');
    await store.set(command('y', 1));

    expect(await store.count('commands:a')).toBe(1);
    expect(await store.clear('commands:a')).toEqual([command('x', 1)]);
    expect(await storage.list('commands:a')).toEqual([]);
    expect(await store.list()).toEqual([command('y', 1)]);
  });
});
