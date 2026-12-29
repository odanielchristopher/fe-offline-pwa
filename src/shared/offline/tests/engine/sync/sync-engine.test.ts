import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  BatchSyncTransport,
  MemoryStorage,
  OfflineEngine,
  type Command,
  type CommandContext,
  type OfflineEngineOptions,
  type SyncResult,
} from '../../../index';
import { FakeNetwork } from '../../connectivity/fake-network';

const engines: OfflineEngine[] = [];
afterEach(() => {
  engines.splice(0).forEach((engine) => engine.dispose());
  vi.useRealTimers();
});

function mount(
  sync: OfflineEngineOptions['sync'] = { mode: 'manual', order: 'lanes' },
  storage = new MemoryStorage(),
) {
  const connectivity = new FakeNetwork('offline');
  const engine = new OfflineEngine({
    storage,
    connectivity,
    sync,
    classifyError: (error) =>
      error instanceof TypeError ? 'transient' : 'conflict',
  });
  engines.push(engine);
  return { engine, connectivity, storage };
}

type Write = { record: string; value: string };
const lane = (write: Write) => write.record;
const a1 = { record: 'A', value: 'one' };
const a2 = { record: 'A', value: 'two' };
const b1 = { record: 'B', value: 'three' };

describe('Phase 3 synchronization', () => {
  it('keeps FIFO global by default even when definitions declare a lane', async () => {
    const { engine, connectivity } = mount({ mode: 'manual' });
    const execute = vi.fn().mockRejectedValueOnce(new Error('Conflict'));
    engine.define({ type: 'write', lane, execute });
    await engine.enqueue('write', a1);
    await engine.enqueue('write', b1);
    connectivity.set('online');
    await engine.sync();
    expect(execute).toHaveBeenCalledTimes(1);
    expect(engine.getSyncSnapshot().readyCount).toBe(0);
  });

  it('blocks only the lane with a terminal failure and keeps order after discard', async () => {
    const { engine, connectivity } = mount();
    const execute = vi.fn().mockRejectedValueOnce(new Error('Conflict'));
    engine.define({ type: 'write', lane, execute });
    const head = await engine.enqueue('write', a1);
    await engine.enqueue('write', a2);
    await engine.enqueue('write', b1);
    connectivity.set('online');
    await engine.sync();
    expect(execute.mock.calls.map(([payload]) => payload)).toEqual([a1, b1]);
    expect(engine.queue.get(head.id)?.lastError?.kind).toBe('conflict');
    await engine.discard(head.id);
    await engine.sync();
    expect(execute.mock.calls.map(([payload]) => payload)).toEqual([
      a1,
      b1,
      a2,
    ]);
  });

  it('restores a backoff deadline, isolates its lane and reuses the operation key', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    const first = mount();
    first.engine.define({
      type: 'write',
      lane,
      execute: () => {
        throw new TypeError('Temporary');
      },
    });
    const head = await first.engine.enqueue('write', a1);
    await first.engine.enqueue('write', a2);
    first.connectivity.set('online');
    await first.engine.sync();
    expect(first.engine.queue.get(head.id)).toMatchObject({
      nextAttemptAt: 11_000,
      attempts: 1,
    });
    first.engine.dispose();

    const second = mount(undefined, first.storage);
    const execute = vi.fn(
      (_payload: Write, context: CommandContext) => context.commandId,
    );
    second.engine.define({ type: 'write', lane, execute });
    await second.engine.restore();
    await second.engine.enqueue('write', b1);
    second.connectivity.set('online');
    await second.engine.sync();
    expect(execute.mock.calls.map(([payload]) => payload)).toEqual([b1]);
    expect(second.engine.getSyncSnapshot()).toMatchObject({
      readyCount: 0,
      nextAttemptAt: 11_000,
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(second.engine.getSyncSnapshot().readyCount).toBe(1);
    expect(execute).toHaveBeenCalledTimes(1);
    await second.engine.sync();
    expect(execute.mock.calls.map(([payload]) => payload)).toEqual([
      b1,
      a1,
      a2,
    ]);
    expect(execute.mock.calls[1][1].commandId).toBe(head.id);
  });

  it('sets a terminal failure at the retry cap and resets the cycle on explicit retry', async () => {
    vi.useFakeTimers();
    const { engine, connectivity } = mount({
      mode: 'manual',
      retry: { maxAttempts: 2, initialDelayMs: 10 },
    });
    engine.define({
      type: 'write',
      lane,
      execute: () => {
        throw new TypeError('Temporary');
      },
    });
    const head = await engine.enqueue('write', a1);
    connectivity.set('online');
    await engine.sync();
    await vi.advanceTimersByTimeAsync(10);
    await engine.sync();
    expect(engine.queue.get(head.id)).toMatchObject({
      status: 'failed',
      retryAttempts: 2,
      attempts: 2,
    });
    await engine.retry(head.id);
    expect(engine.queue.get(head.id)).toMatchObject({
      status: 'pending',
      retryAttempts: 0,
      attempts: 2,
    });
    await engine.sync();
    expect(engine.queue.get(head.id)).toMatchObject({
      status: 'pending',
      retryAttempts: 1,
      attempts: 3,
    });
  });

  it('isolates a restored missing handler and fills the lane on registration', async () => {
    const { engine, connectivity, storage } = mount();
    const legacy = {
      id: 'legacy',
      type: 'old',
      payload: a1,
      status: 'pending',
      attempts: 0,
      createdAt: 1,
      sequence: 1,
    } satisfies Command;
    await storage.set('commands', legacy.id, legacy);
    const execute = vi.fn();
    engine.define({ type: 'write', lane, execute });
    await engine.enqueue('write', b1);
    connectivity.set('online');
    await engine.sync();
    expect(execute.mock.calls.map(([payload]) => payload)).toEqual([b1]);
    engine.define({ type: 'old', lane, execute });
    await vi.waitFor(() => expect(engine.queue.get(legacy.id)?.lane).toBe('A'));
    await engine.sync();
    expect(execute.mock.calls.map(([payload]) => payload)).toEqual([b1, a1]);
  });

  it('marks all batch IDs in flight and settles mixed outcomes by ID', async () => {
    let finish!: (results: readonly SyncResult[]) => void;
    const submit = vi.fn(
      () =>
        new Promise<readonly SyncResult[]>((resolve) => {
          finish = resolve;
        }),
    );
    const { engine, connectivity } = mount({
      mode: 'manual',
      order: 'lanes',
      transport: new BatchSyncTransport(submit),
    });
    engine.define({ type: 'write', lane, execute: vi.fn() });
    const first = await engine.enqueue('write', a1);
    await engine.enqueue('write', a2);
    const second = await engine.enqueue('write', b1);
    connectivity.set('online');
    const syncing = engine.sync();
    expect(engine.sync()).toBe(syncing);
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(engine.queue.getSnapshot().sendingIds).toEqual([
      first.id,
      second.id,
    ]);
    await expect(engine.discard(second.id)).rejects.toThrow('already sending');
    finish([
      { id: second.id, status: 'success', result: 'B accepted' },
      { id: first.id, status: 'error', error: new Error('Conflict') },
    ]);
    await syncing;
    expect(
      engine.queue.list().map(({ payload, status }) => ({ payload, status })),
    ).toEqual([
      { payload: a1, status: 'failed' },
      { payload: a2, status: 'pending' },
    ]);
    expect(engine.queue.getSnapshot().sendingIds).toEqual([]);
  });

  it('backs off a malformed batch and automatically makes the next attempt', async () => {
    vi.useFakeTimers();
    const submit = vi.fn(
      async (commands: readonly Command[]): Promise<SyncResult[]> =>
        submit.mock.calls.length === 1
          ? []
          : commands.map(({ id }) => ({ id, status: 'success', result: id })),
    );
    const { engine, connectivity } = mount({
      mode: 'automatic',
      order: 'lanes',
      transport: new BatchSyncTransport(submit),
    });
    engine.define({ type: 'write', lane, execute: vi.fn() });
    const command = await engine.enqueue('write', a1);
    connectivity.set('online');
    await engine.sync();
    expect(engine.queue.get(command.id)?.lastError?.kind).toBe('transient');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(engine.queue.list()).toEqual([]);
    expect(submit.mock.calls.map(([batch]) => batch[0].id)).toEqual([
      command.id,
      command.id,
    ]);
  });
});

it('deduplicates a replay with a consumer API that honors the stable idempotency key', async () => {
  vi.useFakeTimers();
  const { engine, connectivity } = mount();
  const applied = new Map<string, Write>();
  const applyWrite = vi.fn((value: Write) => value);
  engine.define({
    type: 'write',
    lane,
    execute: (payload, { commandId }) => {
      const prior = applied.get(commandId);
      if (prior) {
        return prior;
      }
      applied.set(commandId, applyWrite(payload));
      throw new TypeError('Response lost after commit');
    },
  });

  const command = await engine.enqueue('write', a1);
  connectivity.set('online');
  await engine.sync();
  expect(engine.queue.get(command.id)?.status).toBe('pending');
  await vi.advanceTimersByTimeAsync(1_000);
  await engine.sync();
  expect(engine.queue.list()).toEqual([]);
  expect(applyWrite).toHaveBeenCalledExactlyOnceWith(a1);
  expect([...applied.keys()]).toEqual([command.id]);
});

it('can use a periodic automatic trigger with reconnect disabled', async () => {
  vi.useFakeTimers();
  const { engine, connectivity } = mount({
    mode: 'automatic',
    reconnect: false,
    intervalMs: 500,
  });
  const execute = vi.fn();
  engine.define({ type: 'write', execute });
  await engine.enqueue('write', a1);
  connectivity.set('online');
  await vi.advanceTimersByTimeAsync(499);
  expect(execute).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(execute).toHaveBeenCalledTimes(1);
  engine.dispose();
  await engine.enqueue('write', b1);
  await vi.advanceTimersByTimeAsync(500);
  expect(execute).toHaveBeenCalledTimes(1);
});

describe('Phase 4 engine signals', () => {
  it('sends only the targeted head and emits dispatched and reopened', async () => {
    const { engine, connectivity } = mount();
    const events: string[] = [];
    engine.subscribe((event) => {
      if ('command' in event)
        events.push(
          `${event.type}:${event.command.payload && (event.command.payload as Write).value}`,
        );
    });
    const execute = vi.fn().mockRejectedValueOnce(new Error('Conflict'));
    engine.define({ type: 'write', lane, execute });
    const head = await engine.enqueue('write', a1);
    await engine.enqueue('write', a2);
    await engine.enqueue('write', b1);
    expect(engine.getSyncSnapshot().canDispatch).toBe(false);
    connectivity.set('online');
    expect(engine.getSyncSnapshot().canDispatch).toBe(true);

    await engine.sync({ target: head.id });
    expect(execute).toHaveBeenCalledTimes(1);
    await engine.retry(head.id);
    await engine.sync({ target: head.id });
    expect(execute.mock.calls.map(([write]) => write.value)).toEqual([
      'one',
      'one',
    ]);
    expect(
      engine.queue.list().map(({ payload }) => (payload as Write).value),
    ).toEqual(['two', 'three']);
    expect(events).toEqual([
      'dispatched:one',
      'failed:one',
      'reopened:one',
      'dispatched:one',
      'completed:one',
    ]);
  });
});

describe('Attempts counted when sending', () => {
  it('stores the attempt before calling the transport', async () => {
    const { engine, connectivity, storage } = mount();
    const stored: unknown[] = [];
    engine.define({
      type: 'write',
      lane,
      execute: async (_payload: Write, { commandId }) => {
        stored.push(await storage.get('commands', commandId));
      },
    });
    const dispatched = vi.fn();
    engine.subscribe((event) => {
      if (event.type === 'dispatched') dispatched(event);
    });
    await engine.enqueue('write', a1);
    connectivity.set('online');
    await engine.sync();
    expect(stored).toEqual([expect.objectContaining({ attempts: 1 })]);
    expect(dispatched).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        attempt: 1,
        command: expect.objectContaining({ attempts: 1 }),
      }),
    );
  });

  it('keeps the attempt of a send the session did not see finish', async () => {
    const first = mount();
    const started = vi.fn(() => new Promise<never>(() => undefined));
    first.engine.define({ type: 'write', lane, execute: started });
    const { id } = await first.engine.enqueue('write', a1);
    first.connectivity.set('online');
    void first.engine.sync();
    await vi.waitFor(() => expect(started).toHaveBeenCalled());

    const second = mount(undefined, first.storage);
    await second.engine.restore();
    expect(second.engine.queue.get(id)).toMatchObject({
      status: 'pending',
      attempts: 1,
    });
    expect(second.engine.queue.get(id)).not.toHaveProperty('retryAttempts');
  });

  it('sends nothing when the attempt cannot be stored', async () => {
    const { engine, connectivity, storage } = mount();
    const execute = vi.fn();
    engine.define({ type: 'write', lane, execute });
    const { id } = await engine.enqueue('write', a1);
    connectivity.set('online');
    vi.spyOn(storage, 'set').mockRejectedValueOnce(new Error('Quota'));

    await expect(engine.sync()).rejects.toThrow('Quota');
    expect(execute).not.toHaveBeenCalled();
    expect(engine.queue.get(id)?.attempts).toBe(0);
    expect(engine.queue.getSnapshot().sendingIds).toEqual([]);

    await engine.sync();
    expect(execute).toHaveBeenCalledTimes(1);
    expect(engine.queue.list()).toEqual([]);
  });
});
