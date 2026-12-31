import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CommandDiscardedError,
  MemoryStorage,
  OfflineEngine,
  type EngineEvent,
  type OfflineEngineOptions,
} from '../../index';
import { FakeNetwork } from '../connectivity/fake-network';

const engines: OfflineEngine[] = [];
afterEach(() => engines.splice(0).forEach((engine) => engine.dispose()));

function setup(options: Partial<OfflineEngineOptions> = {}) {
  let sequence = 0;
  const storage = options.storage ?? new MemoryStorage();
  const connectivity = new FakeNetwork('offline');
  const engine = new OfflineEngine({
    storage,
    connectivity,
    generateId: () => `command-${++sequence}`,
    ...options,
  });
  engines.push(engine);
  return { engine, storage, connectivity };
}

function pending(engine: OfflineEngine, count: number) {
  return vi.waitFor(() => expect(engine.queue.list()).toHaveLength(count));
}

describe('OfflineEngine', () => {
  it('shares sync and preserves FIFO across local and server confirmation', async () => {
    const { engine, connectivity, storage } = setup({
      sync: { mode: 'manual' },
    });
    const events = vi.fn<(event: EngineEvent) => void>();
    const execute = vi.fn((payload: string) => payload.toUpperCase());
    engine.subscribe(events);
    engine.define({ type: 'write', execute });
    const first = await engine.enqueue('write', 'first');
    const second = engine.send<string>('write', 'second');
    await pending(engine, 2);
    expect(execute).not.toHaveBeenCalled();

    connectivity.set('online');
    const sync = engine.sync();
    expect(engine.sync()).toBe(sync);
    await sync;
    await expect(second).resolves.toBe('SECOND');
    expect(execute.mock.calls.map(([payload]) => payload)).toEqual([
      'first',
      'second',
    ]);
    const sent = { ...first, attempts: 1 };
    expect(events.mock.calls.map(([event]) => event)).toEqual([
      { type: 'dispatched', command: sent, attempt: 1 },
      { type: 'completed', command: sent, result: 'FIRST', awaited: false },
      expect.objectContaining({ type: 'dispatched', attempt: 1 }),
      expect.objectContaining({
        type: 'completed',
        result: 'SECOND',
        awaited: true,
      }),
      {
        type: 'syncCompleted',
        report: expect.objectContaining({
          completed: ['command-1', 'command-2'],
        }),
      },
    ]);
    expect(await storage.list('commands')).toEqual([]);
  });

  it('stores the payload as it was when the write was requested', async () => {
    const { engine } = setup();
    engine.define({ type: 'write', execute: vi.fn() });
    const enqueued = { name: 'before' };
    const sent = { name: 'before' };

    const stored = engine.enqueue('write', enqueued);
    void engine.send('write', sent).catch(() => {});
    enqueued.name = 'after';
    sent.name = 'after';

    await stored;
    await pending(engine, 2);
    expect(engine.queue.list().map(({ payload }) => payload)).toEqual([
      { name: 'before' },
      { name: 'before' },
    ]);
  });

  it('keeps the head pending on network failure and blocks subsequent commands', async () => {
    const networkError = new Error('Network error');
    const validation = new Error('Invalid input');
    const { engine, connectivity } = setup({
      sync: { mode: 'manual' },
      isNetworkError: (error) => error === networkError,
    });
    const execute = vi
      .fn()
      .mockRejectedValueOnce(networkError)
      .mockRejectedValueOnce(validation)
      .mockResolvedValue('done');
    engine.define({ type: 'write', execute });
    const waiting = engine.send('write', 'head');
    const rejected = expect(waiting).rejects.toBe(validation);
    await pending(engine, 1);
    const second = await engine.enqueue('write', 'tail');
    const head = engine.queue.list()[0];
    connectivity.set('online');

    await engine.sync();
    expect(execute.mock.calls.map(([payload]) => payload)).toEqual(['head']);
    expect(engine.queue.get(head.id)).toMatchObject({
      status: 'pending',
      attempts: 1,
      lastError: { kind: 'network', name: 'Error', message: 'Network error' },
    });

    const deadline = engine.queue.get(head.id)?.nextAttemptAt;
    await engine.sync();
    expect(execute).toHaveBeenCalledTimes(1);
    vi.useFakeTimers();
    try {
      vi.setSystemTime(deadline!);
      await engine.sync();
    } finally {
      vi.useRealTimers();
    }
    await rejected;
    expect(engine.queue.get(head.id)).toMatchObject({
      status: 'failed',
      attempts: 2,
    });
    await engine.sync();
    expect(execute.mock.calls.map(([payload]) => payload)).toEqual([
      'head',
      'head',
    ]);
    await engine.retry(head.id);
    expect(engine.queue.list()).toMatchObject([
      { id: head.id, status: 'pending', attempts: 2 },
      { id: second.id, status: 'pending', attempts: 0 },
    ]);
    await engine.sync();
    expect(execute.mock.calls.map(([payload]) => payload)).toEqual([
      'head',
      'head',
      'head',
      'tail',
    ]);
  });

  it('applies a consumer policy for a first awaited validation failure and keeps sending', async () => {
    const { engine, connectivity, storage } = setup({
      sync: { mode: 'manual' },
      classifyError: () => 'validation',
      onTerminalFailure: ({ kind, command, awaited }) =>
        kind === 'validation' && awaited && command.attempts === 1
          ? 'remove'
          : 'retain',
    });
    const error = new Error('Rejected');
    const execute = vi
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce('done');
    engine.define({ type: 'write', execute });
    const first = engine.send('write', 'first');
    const rejected = expect(first).rejects.toBe(error);
    await pending(engine, 1);
    await engine.enqueue('write', 'second');
    connectivity.set('online');
    await engine.sync();
    await rejected;
    expect(execute.mock.calls.map(([payload]) => payload)).toEqual([
      'first',
      'second',
    ]);
    expect(await storage.list('commands')).toEqual([]);
  });

  it('marks a locally confirmed failure and resumes after discarding the head', async () => {
    const { engine, connectivity } = setup({ sync: { mode: 'manual' } });
    const execute = vi
      .fn()
      .mockRejectedValueOnce(new Error('Rejected'))
      .mockResolvedValue('done');
    engine.define({ type: 'write', execute });
    const first = await engine.enqueue('write', 'first');
    await engine.enqueue('write', 'second');
    connectivity.set('online');

    await engine.sync();
    expect(engine.queue.get(first.id)).toMatchObject({
      status: 'failed',
      attempts: 1,
    });
    expect(execute.mock.calls.map(([payload]) => payload)).toEqual(['first']);
    await engine.discard(first.id);
    await engine.sync();
    expect(execute.mock.calls.map(([payload]) => payload)).toEqual([
      'first',
      'second',
    ]);
  });

  it('rejects a discarded waiter after durable deletion', async () => {
    const { engine, storage } = setup();
    const waiting = engine.send('write', 'discard');
    const rejected = expect(waiting).rejects.toBeInstanceOf(
      CommandDiscardedError,
    );
    await pending(engine, 1);
    await engine.discard(engine.queue.list()[0].id);
    await rejected;
    expect(await storage.list('commands')).toEqual([]);
  });

  it('waits for a missing handler in FIFO order and sends when it appears', async () => {
    const { engine, connectivity } = setup();
    const events = vi.fn();
    engine.subscribe(events);
    const execute = vi.fn((payload: string) => payload);
    engine.define({ type: 'known', execute });
    const first = await engine.enqueue('unknown', 'first');
    await engine.enqueue('known', 'second');
    expect(engine.queue.getSnapshot().waitingForHandler).toEqual([first]);

    connectivity.set('online');
    await engine.sync();
    expect(execute).not.toHaveBeenCalled();
    engine.define({ type: 'unknown', execute });
    expect(engine.queue.getSnapshot().waitingForHandler).toEqual([]);
    await pending(engine, 0);
    expect(execute.mock.calls.map(([payload]) => payload)).toEqual([
      'first',
      'second',
    ]);
    expect(events).toHaveBeenCalledWith({
      type: 'waitingForHandler',
      command: first,
      reason: 'missing-type',
    });
    expect(events).toHaveBeenCalledWith({
      type: 'handlerAvailable',
      command: first,
    });
  });

  it('rejects a strict restore with missing handlers and allows a new restore', async () => {
    const storage = new MemoryStorage();
    const previous = setup({ storage }).engine;
    const queued = await previous.enqueue('missing', 'value');
    const { engine } = setup({ storage, missingHandler: 'strict' });
    await expect(engine.restore()).rejects.toThrow('handlers missing: missing');
    engine.define({ type: 'missing', execute: vi.fn() });
    await expect(engine.restore()).resolves.toBeUndefined();
    expect(engine.queue.list()).toEqual([queued]);
  });

  it('restores and sends online automatically, but manual mode only starts new work in an empty queue', async () => {
    const storage = new MemoryStorage();
    const old = setup({ storage }).engine;
    await old.enqueue('write', 'restored');
    const online = new FakeNetwork();
    const automatic = setup({ storage, connectivity: online }).engine;
    const execute = vi.fn((value: string) => value);
    automatic.define({ type: 'write', execute });
    await automatic.restore();
    await pending(automatic, 0);
    expect(execute).toHaveBeenCalledWith(
      'restored',
      expect.objectContaining({ commandId: 'command-1' }),
    );

    const manual = setup({
      connectivity: online,
      sync: { mode: 'manual' },
    }).engine;
    let finish!: (value: string) => void;
    const firstResult = new Promise<string>((resolve) => {
      finish = resolve;
    });
    const send = vi
      .fn()
      .mockReturnValueOnce(firstResult)
      .mockReturnValue('second');
    manual.define({ type: 'write', execute: send });
    await manual.enqueue('write', 'first');
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    const second = await manual.enqueue('write', 'second');
    finish('first');
    await pending(manual, 1);
    online.set('offline');
    online.set('online');
    expect(manual.queue.list()).toEqual([second]);
    expect(send.mock.calls.map(([payload]) => payload)).toEqual(['first']);
    await manual.sync();
    expect(send.mock.calls.map(([payload]) => payload)).toEqual([
      'first',
      'second',
    ]);
  });

  it('does not execute a command another tab removed and continues with the next', async () => {
    const { engine, storage, connectivity } = setup({
      sync: { mode: 'manual' },
    });
    const execute = vi.fn();
    engine.define({ type: 'write', execute });
    const first = await engine.enqueue('write', 'first');
    await engine.enqueue('write', 'second');
    await storage.delete('commands', first.id);
    connectivity.set('online');
    await engine.sync();
    expect(execute.mock.calls.map(([payload]) => payload)).toEqual(['second']);
  });

  it('keeps the first definition when the type is declared twice', async () => {
    const { engine, connectivity } = setup();
    const first = vi.fn();
    const duplicate = vi.fn();
    engine.define({ type: 'write', execute: first });
    engine.define({ type: 'write', execute: first });
    engine.define({ type: 'write', execute: duplicate });
    await engine.enqueue('write', 'value');
    connectivity.set('online');
    await engine.sync();
    expect(first).toHaveBeenCalledExactlyOnceWith(
      'value',
      expect.objectContaining({ commandId: 'command-1' }),
    );
    expect(duplicate).not.toHaveBeenCalled();
  });
});
