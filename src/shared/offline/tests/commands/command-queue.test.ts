import { describe, expect, it, vi } from 'vitest';

import { CommandQueue } from '../../commands/command-queue';
import { MemoryStorage } from '../../storage/memory-storage';

function createQueue(storage = new MemoryStorage()) {
  let id = 0;
  return new CommandQueue(storage, { generateId: () => String(++id) });
}

describe('CommandQueue', () => {
  it('serializes concurrent enqueues, updates and removals', async () => {
    const storage = new MemoryStorage();
    const queue = createQueue(storage);
    const [first, second] = await Promise.all([
      queue.enqueue('edit', { name: 'One' }),
      queue.enqueue('delete', 'two'),
    ]);
    expect(queue.list()).toEqual([first, second]);
    expect(second.sequence).toBe(first.sequence + 1);

    await queue.update(first.id, {
      status: 'failed',
      attempts: 1,
      lastError: { name: 'Error', message: 'Rejected' },
    });
    await queue.remove(second.id);
    expect(queue.get(second.id)).toBeUndefined();
    expect(await storage.list('commands')).toEqual([
      expect.objectContaining({ id: first.id, status: 'failed', attempts: 1 }),
    ]);
  });

  it('restores persisted order and resumes the sequence above the maximum', async () => {
    const storage = new MemoryStorage();
    const queue = createQueue(storage);
    const first = await queue.enqueue('edit', 'one');
    const second = await queue.enqueue('edit', 'two');
    await storage.delete('commands', first.id);
    await storage.set('commands', first.id, first);
    queue.setSending(second.id);

    const restored = new CommandQueue(storage, { generateId: () => 'fresh' });
    await restored.restore();
    expect(restored.list()).toEqual([first, second]);
    expect(restored.getSnapshot().sendingIds).toEqual([]);
    expect((await restored.enqueue('delete', 'three')).sequence).toBe(
      second.sequence + 1,
    );
  });

  it('publishes stable snapshots after persistence and isolates listeners', async () => {
    const reportListenerError = vi.fn();
    class TestQueue extends CommandQueue {
      protected override reportListenerError = reportListenerError;
    }
    const storage = new MemoryStorage();
    const queue = new TestQueue(storage, { generateId: () => 'one' });
    const initial = queue.getSnapshot();
    expect(queue.getSnapshot()).toBe(initial);
    const fail = new Error('Observer');
    queue.subscribe(() => {
      throw fail;
    });
    const listener = vi.fn(() => expect(queue.getSnapshot()).not.toBe(initial));
    const unsubscribe = queue.subscribe(listener);

    const command = await queue.enqueue('edit', null);
    expect(reportListenerError).toHaveBeenCalledWith(fail);
    expect(listener).toHaveBeenCalledWith({ type: 'enqueued', command });
    expect(await storage.get('commands', command.id)).toEqual(command);
    const queued = queue.getSnapshot();
    unsubscribe();
    queue.setSending(command.id);
    expect(queue.getSnapshot()).not.toBe(queued);
    expect(await storage.get('commands', command.id)).toEqual(command);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('keeps the old snapshot when writing fails', async () => {
    const storage = new MemoryStorage();
    const queue = createQueue(storage);
    const snapshot = queue.getSnapshot();
    vi.spyOn(storage, 'set').mockRejectedValueOnce(new Error('Quota'));
    await expect(queue.enqueue('edit', 'one')).rejects.toThrow('Quota');
    expect(queue.getSnapshot()).toBe(snapshot);
    expect((await queue.enqueue('edit', 'two')).sequence).toBe(1);
  });
});
