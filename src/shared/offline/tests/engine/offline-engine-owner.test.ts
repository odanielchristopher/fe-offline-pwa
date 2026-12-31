import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CommandDiscardedError,
  CommandOwnerChangedError,
  MemoryStorage,
  OfflineEngine,
  OwnerScopedStore,
  type EngineEvent,
  type OfflineStorage,
  type OfflineEngineOptions,
  type OwnerChange,
} from '../../index';
import { FakeNetwork } from '../connectivity/fake-network';

const engines: OfflineEngine[] = [];
afterEach(() => engines.splice(0).forEach((engine) => engine.dispose()));

let sequence = 0;
function setup(options: Partial<OfflineEngineOptions> = {}) {
  const storage = options.storage ?? new MemoryStorage();
  const connectivity = new FakeNetwork('offline');
  const engine = new OfflineEngine({
    storage,
    connectivity,
    sync: { mode: 'manual' },
    owner: { onChange: 'keep' },
    generateId: () => `command-${++sequence}`,
    ...options,
  });
  const events: EngineEvent[] = [];
  engine.subscribe((event) => events.push(event));
  const execute = vi.fn(async (payload: string) => payload);
  engine.define({ type: 'save', execute });
  engines.push(engine);
  return { engine, storage, connectivity, events, execute };
}

class RecordingStore extends OwnerScopedStore {
  readonly cleared: string[] = [];
  async clear(owner: string): Promise<void> {
    this.cleared.push(owner);
  }
}

const stored = (storage: OfflineStorage, owner: string) =>
  storage.list(`commands:${encodeURIComponent(owner)}`);

describe('OfflineEngine owner', () => {
  it('changes nothing without the option', async () => {
    const { engine } = setup({ owner: undefined });
    expect(engine.getOwner()).toBeUndefined();
    expect(engine.inspect()).not.toHaveProperty('owner');
    await expect(engine.setOwner('a')).rejects.toThrow('owner option');
    await engine.enqueue('save', 'x');
  });

  it('requires an explicit change policy', () => {
    expect(() =>
      setup({ owner: {} as unknown as OfflineEngineOptions['owner'] }),
    ).toThrow('onChange');
  });

  it('stays inactive without an owner: nothing is stored or sent', async () => {
    const { engine, connectivity, storage } = setup();
    await engine.restore();
    expect(engine.getOwner()).toBeNull();
    expect(engine.inspect().owner).toBeNull();
    await expect(engine.enqueue('save', 'x')).rejects.toThrow('no owner');
    connectivity.set('online');
    await engine.sync();
    expect(await storage.list('commands')).toEqual([]);
    expect(engine.getSyncSnapshot().canDispatch).toBe(false);
  });

  it('keeps each owner in its own collection and sends only the current one', async () => {
    const onChange = vi.fn<(change: OwnerChange) => 'keep'>(() => 'keep');
    const { engine, storage, connectivity, execute, events } = setup({
      owner: { onChange },
    });
    await engine.setOwner('tech/1');
    await engine.enqueue('save', 'from-1');
    expect(await stored(storage, 'tech/1')).toHaveLength(1);

    await engine.setOwner('tech-2');
    expect(onChange).toHaveBeenCalledExactlyOnceWith({
      previous: 'tech/1',
      next: 'tech-2',
      pendingCount: 1,
    });
    expect(engine.queue.list()).toEqual([]);
    expect(engine.inspect().owner).toBe('tech-2');
    connectivity.set('online');
    await engine.sync();
    expect(execute).not.toHaveBeenCalled();

    await engine.setOwner('tech/1');
    await engine.sync();
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      'from-1',
      expect.objectContaining({ commandId: expect.any(String) }),
    );
    expect(
      events.flatMap((event) =>
        event.type === 'ownerChanged' ? [[event.previous, event.owner]] : [],
      ),
    ).toEqual([
      [null, 'tech/1'],
      ['tech/1', 'tech-2'],
      ['tech-2', 'tech/1'],
    ]);
  });

  it('treats signing in again with the same owner, even after a reload, as no change', async () => {
    const storage = new MemoryStorage();
    const onChange = vi.fn(() => 'clear' as const);
    const first = setup({ storage, owner: { onChange } }).engine;
    await first.setOwner('a');
    await first.enqueue('save', 'kept');
    await first.setOwner(null);
    await first.setOwner('a');

    const reloaded = setup({ storage, owner: { onChange } }).engine;
    await reloaded.setOwner('a');
    expect(onChange).not.toHaveBeenCalled();
    expect(reloaded.queue.list().map(({ payload }) => payload)).toEqual([
      'kept',
    ]);

    // The last owner survives the reload, so another one is a change.
    const third = setup({ storage, owner: { onChange } }).engine;
    await third.setOwner('b');
    expect(onChange).toHaveBeenCalledExactlyOnceWith({
      previous: 'a',
      next: 'b',
      pendingCount: 1,
    });
    expect(await stored(storage, 'a')).toEqual([]);
  });

  it('clears the previous owner and its stores when the policy says so', async () => {
    const store = new RecordingStore();
    const { engine, storage, events } = setup({
      owner: { onChange: async () => 'clear' as const, stores: [store] },
    });
    await engine.setOwner('a');
    const command = await engine.enqueue('save', 'lost');
    await engine.setOwner('b');

    expect(await stored(storage, 'a')).toEqual([]);
    expect(store.cleared).toEqual(['a']);
    expect(events).toContainEqual({
      type: 'ownerCleared',
      owner: 'a',
      commands: [command],
    });
  });

  it('rejects senders of the owner who left', async () => {
    const { engine } = setup();
    await engine.setOwner('a');
    const sent = engine.send('save', 'waiting');
    await vi.waitFor(() => expect(engine.queue.list()).toHaveLength(1));
    await engine.setOwner(null);
    await expect(sent).rejects.toBeInstanceOf(CommandOwnerChangedError);
  });

  it('waits for the send in progress before changing owner', async () => {
    const { engine, storage, connectivity, execute } = setup();
    let finish: (value: string) => void = () => undefined;
    execute.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    await engine.setOwner('a');
    await engine.enqueue('save', 'slow');
    connectivity.set('online');
    const pass = engine.sync();
    await vi.waitFor(() => expect(execute).toHaveBeenCalledOnce());

    let changed = false;
    const change = engine.setOwner('b').then(() => (changed = true));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(changed).toBe(false);
    finish('done');
    await Promise.all([pass, change]);
    expect(await stored(storage, 'a')).toEqual([]);
  });

  it('clears the current owner, abandoning the send in progress', async () => {
    const store = new RecordingStore();
    const { engine, storage, connectivity, execute, events } = setup({
      owner: { onChange: 'keep', stores: [store] },
    });
    let finish: (value: string) => void = () => undefined;
    execute.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    await engine.setOwner('a');
    const sending = engine.send('save', 'in-flight');
    sending.catch(() => undefined);
    await vi.waitFor(() => expect(engine.queue.list()).toHaveLength(1));
    await engine.enqueue('save', 'queued');
    connectivity.set('online');
    const pass = engine.sync();
    await vi.waitFor(() => expect(execute).toHaveBeenCalledOnce());

    await engine.clearOwner('a');
    expect(engine.getOwner()).toBe('a');
    expect(engine.queue.list()).toEqual([]);
    expect(await stored(storage, 'a')).toEqual([]);
    expect(store.cleared).toEqual(['a']);
    await expect(sending).rejects.toBeInstanceOf(CommandDiscardedError);

    finish('late');
    await pass;
    expect(execute).toHaveBeenCalledOnce();
    expect(events.map(({ type }) => type)).not.toContain('completed');

    await engine.enqueue('save', 'after');
    await engine.sync();
    expect(execute).toHaveBeenLastCalledWith(
      'after',
      expect.objectContaining({ commandId: expect.any(String) }),
    );
  });

  it('clears another owner without touching the current queue', async () => {
    const { engine, storage } = setup();
    await engine.setOwner('a');
    await engine.enqueue('save', 'of-a');
    await engine.setOwner('b');
    await engine.enqueue('save', 'of-b');

    await engine.clearOwner('a');
    expect(await stored(storage, 'a')).toEqual([]);
    expect(engine.queue.list().map(({ payload }) => payload)).toEqual(['of-b']);
    await expect(engine.clearOwner('')).rejects.toThrow(TypeError);
  });

  it("migrates the new owner's commands even when strict mode rejects", async () => {
    const storage = new MemoryStorage();
    const base = {
      status: 'pending' as const,
      attempts: 0,
      createdAt: 1,
      version: 1,
    };
    await storage.set('commands:a', 'm1', {
      ...base,
      id: 'm1',
      type: 'rename',
      payload: { name: 'Ana Lima' },
      sequence: 1,
    });
    await storage.set('commands:a', 'u1', {
      ...base,
      id: 'u1',
      type: 'unknown',
      payload: {},
      sequence: 2,
    });
    const { engine, connectivity } = setup({
      storage,
      missingHandler: 'strict',
    });
    const execute = vi.fn();
    engine.define({
      type: 'rename',
      version: 2,
      migrate: { 1: (old: { name: string }) => ({ first: old.name }) },
      execute,
    });

    await expect(engine.setOwner('a')).rejects.toThrow('unknown');

    expect(engine.getOwner()).toBe('a');
    expect(engine.queue.get('m1')).toMatchObject({
      version: 2,
      payload: { first: 'Ana Lima' },
    });
    connectivity.set('online');
    await engine.sync();
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      { first: 'Ana Lima' },
      expect.objectContaining({ commandId: 'm1' }),
    );
  });

  it('resumes automatic sync when an owner change fails', async () => {
    const onChange = vi.fn(() => {
      // Connection returns while the engine is switching, then the person
      // dismisses the question.
      context.connectivity.set('online');
      throw new Error('dismissed');
    });
    const context = setup({
      sync: { mode: 'automatic' },
      owner: { onChange },
    });
    const { engine, execute } = context;
    await engine.setOwner('a');
    await engine.enqueue('save', 'of-a');

    await expect(engine.setOwner('b')).rejects.toThrow('dismissed');

    expect(engine.getOwner()).toBe('a');
    await vi.waitFor(() =>
      expect(execute).toHaveBeenCalledExactlyOnceWith(
        'of-a',
        expect.objectContaining({ commandId: expect.any(String) }),
      ),
    );
  });
});
