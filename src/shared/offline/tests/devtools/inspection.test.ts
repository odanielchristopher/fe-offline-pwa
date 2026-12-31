import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  OfflineInspector,
  SyncPause,
  type CommandTransition,
} from '../../devtools';
import {
  BatchSyncTransport,
  CommandQueue,
  MemoryStorage,
  OfflineEngine,
  type SyncOptions,
  type SyncResult,
} from '../../index';
import { FakeNetwork } from '../connectivity/fake-network';

const cleanup: (() => void)[] = [];
afterEach(() => {
  cleanup
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose());
  vi.useRealTimers();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

/** The history without the entries about records. */
function transitions(inspector: OfflineInspector): CommandTransition[] {
  return inspector
    .getSnapshot()
    .history.filter((event) => event.action !== 'server-id-assigned');
}

function setup(sync: SyncOptions, staleAfterMs?: number) {
  const connectivity = new FakeNetwork('offline');
  const storage = new MemoryStorage();
  const pause = new SyncPause();
  const engine = new OfflineEngine({
    storage,
    connectivity,
    sync: { ...sync, pause },
  });
  const inspector = new OfflineInspector(engine, {
    pause,
    staleAfterMs,
    minimumDurability: 'persistent',
  });
  inspector.start();
  cleanup.push(
    () => engine.dispose(),
    () => inspector.dispose(),
  );
  return { engine, inspector, connectivity, storage, pause };
}

describe('command inspection', () => {
  it.each(['fifo', 'lanes'] as const)(
    'uses the scheduler to explain readiness under %s ordering',
    async (order) => {
      const { engine, inspector, connectivity } = setup({
        mode: 'manual',
        order,
      });
      const execute = vi
        .fn()
        .mockRejectedValueOnce(new Error('secret terminal response'))
        .mockResolvedValue('secret response payload');
      engine.define({
        type: 'save',
        lane: (payload: string) => payload,
        execute,
      });
      const head = await engine.enqueue('save', 'a');
      await engine.enqueue('save', 'a');
      await engine.enqueue('save', 'b');
      expect(engine.inspect().commands[0].eligibility).toEqual({
        state: 'offline',
      });

      connectivity.set('online');
      expect(
        engine
          .inspect()
          .commands.filter(({ eligibility }) => eligibility.state === 'ready'),
      ).toHaveLength(engine.getSyncSnapshot().readyCount);
      await engine.sync();
      expect(execute).toHaveBeenCalledTimes(order === 'fifo' ? 1 : 2);

      const [failed, waiting] = engine.inspect().commands;
      expect(failed.lane).toBe(order === 'fifo' ? null : 'a');
      expect(failed.eligibility.state).toBe('failed');
      expect(waiting.eligibility).toEqual({
        state: 'queued',
        blockerId: head.id,
      });
      expect(
        inspector
          .getSnapshot()
          .warnings.filter(({ type }) => type === 'blocked-lane'),
      ).toEqual([
        { type: 'blocked-lane', lane: failed.lane, blockerId: head.id },
      ]);

      expect(engine.inspect().lanes).toEqual(
        order === 'fifo'
          ? [
              {
                lane: null,
                headId: head.id,
                commandIds: [head.id, waiting.command.id, expect.any(String)],
                state: 'failed',
              },
            ]
          : [
              {
                lane: 'a',
                headId: head.id,
                commandIds: [head.id, waiting.command.id],
                state: 'failed',
              },
            ],
      );

      await inspector.retry(head.id);
      expect(execute).toHaveBeenCalledTimes(order === 'fifo' ? 2 : 3);
      expect(
        engine.inspect().commands.map(({ command }) => command.id),
      ).toEqual(
        order === 'fifo'
          ? [waiting.command.id, expect.any(String)]
          : [waiting.command.id],
      );
      expect(engine.inspect().lanes[0]).toMatchObject({
        headId: waiting.command.id,
        state: 'ready',
      });
      expect(inspector.getSnapshot().warnings.map(({ type }) => type)).toEqual([
        'insufficient-durability',
      ]);
      const { history } = inspector.getSnapshot();
      expect(
        transitions(inspector)
          .filter(({ commandId }) => commandId === head.id)
          .map(({ action, attempts }) => [action, attempts]),
      ).toEqual([
        ['enqueued', 0],
        ['dispatched', 1],
        ['failed', 1],
        ['reopened', 1],
        ['dispatched', 2],
        ['completed', 2],
      ]);
      expect(JSON.stringify(history)).not.toContain('secret');
    },
  );

  it.each(['manual', 'automatic'] as const)(
    'pauses only new dispatches in %s mode',
    async (mode) => {
      const { engine, inspector, connectivity, pause } = setup({ mode });
      const flight = deferred<void>();
      const execute = vi
        .fn()
        .mockReturnValueOnce(flight.promise)
        .mockResolvedValue(undefined);
      engine.define({ type: 'save', execute });
      const first = await engine.enqueue('save', {});
      const second = await engine.enqueue('save', {});
      connectivity.set('online');
      const sync = engine.sync();
      await vi.waitFor(() => expect(execute).toHaveBeenCalledTimes(1));

      inspector.setPaused(true);
      await expect(inspector.discard(first.id)).rejects.toThrow(
        'already sending',
      );
      expect(engine.inspect().commands[0].eligibility.state).toBe('sending');
      flight.resolve();
      await sync;
      expect(execute).toHaveBeenCalledTimes(1);
      expect(engine.inspect()).toMatchObject({
        connectivity: 'online',
        paused: true,
      });
      expect(engine.inspect().commands[0].eligibility.state).toBe('paused');
      expect(engine.getSyncSnapshot().canDispatch).toBe(false);
      expect(
        (await inspector.readStorage()).commands.map(({ id }) => id),
      ).toEqual([second.id]);

      pause.setPaused(false);
      expect(engine.getSyncSnapshot().canDispatch).toBe(true);
      if (mode === 'manual') {
        expect(engine.getSyncSnapshot().readyCount).toBe(1);
        expect(execute).toHaveBeenCalledTimes(1);
        await engine.sync();
      }
      await vi.waitFor(() => expect(execute).toHaveBeenCalledTimes(2));
      await engine.sync();
    },
  );

  it('records each batch dispatch and exposes the persisted backoff deadline', async () => {
    const flight = deferred<readonly SyncResult[]>();
    const submit = vi.fn(() => flight.promise);
    const { engine, inspector, connectivity, pause } = setup({
      mode: 'manual',
      order: 'lanes',
      transport: new BatchSyncTransport(submit, 2),
    });
    engine.define({
      type: 'save',
      lane: (value: string) => value,
      execute: () => undefined,
    });
    const first = await engine.enqueue('save', 'a');
    const second = await engine.enqueue('save', 'b');
    connectivity.set('online');
    const sync = engine.sync();
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(
      transitions(inspector)
        .filter(({ action }) => action === 'dispatched')
        .map(({ commandId }) => commandId),
    ).toEqual([first.id, second.id]);
    expect(
      engine.inspect().commands.map(({ eligibility }) => eligibility.state),
    ).toEqual(['sending', 'sending']);
    pause.setPaused(true);
    connectivity.set('offline');
    flight.resolve([
      { id: first.id, status: 'error', error: new Error('network') },
      { id: second.id, status: 'success', result: null },
    ]);
    await sync;
    connectivity.set('online');
    pause.setPaused(false);
    const [pending] = engine.inspect().commands;
    expect(pending.eligibility).toEqual({
      state: 'backoff',
      nextAttemptAt: pending.command.nextAttemptAt,
    });
    expect(inspector.getSnapshot().history.at(-2)).toMatchObject({
      action: 'retry-scheduled',
      failureKind: 'network',
    });
  });

  it('reads detached storage in sequence after queued writes without restoring or writing', async () => {
    const storage = new MemoryStorage();
    const first = new CommandQueue(storage, { generateId: () => 'z' });
    const firstWrite = first.enqueue('save', { count: 1 });
    const read = first.inspectStored();
    await firstWrite;
    expect((await read).commands.map(({ id }) => id)).toEqual(['z']);
    const other = new CommandQueue(storage, { generateId: () => 'a' });
    const restored = await other.inspectStored();
    expect(other.list()).toEqual([]);
    expect(restored.commands[0].payload).toEqual({ count: 1 });
    await other.restore();
    await other.enqueue('save', null);
    await storage.set('other', 'value', { ignored: true });
    expect((await other.inspectStored()).commands.map(({ id }) => id)).toEqual([
      'z',
      'a',
    ]);
  });

  it('updates active warnings when commands age, handlers register or records are discarded', async () => {
    vi.useFakeTimers();
    const { engine, inspector } = setup({ mode: 'manual' }, 50);
    expect(inspector.getSnapshot()).toBe(inspector.getSnapshot());
    const first = await engine.enqueue('missing', {});
    await engine.enqueue('missing', {});
    await Promise.resolve();
    expect(inspector.getSnapshot().warnings.map(({ type }) => type)).toEqual([
      'unknown-handler',
      'blocked-lane',
      'unknown-handler',
      'insufficient-durability',
    ]);
    await vi.advanceTimersByTimeAsync(50);
    expect(
      inspector
        .getSnapshot()
        .warnings.filter(({ type }) => type === 'stale-command'),
    ).toHaveLength(2);
    engine.define({ type: 'missing', execute: () => undefined });
    await inspector.discard(first.id);
    expect(inspector.getSnapshot().warnings.map(({ type }) => type)).toEqual([
      'stale-command',
      'insufficient-durability',
    ]);
    expect(inspector.getSnapshot().history.at(-1)).toMatchObject({
      action: 'discarded',
      commandId: first.id,
    });
  });

  it('records merged writes and edits, with the ID an edit replaced', async () => {
    const { engine, inspector, connectivity } = setup({ mode: 'manual' });
    engine.define({
      type: 'save',
      subject: ({ id }: { id: string; note: string }) => ({
        entity: 'user',
        id,
      }),
      compact: 'latest',
      execute: () => Promise.reject(new Error('refused')),
    });
    const first = await engine.enqueue('save', { id: '7', note: 'hidden 1' });
    await engine.enqueue('save', { id: '7', note: 'hidden 2' });
    await engine.edit(first.id, { id: '7', note: 'hidden 3' });
    connectivity.set('online');
    await engine.sync();
    const edited = await engine.edit(first.id, { id: '7', note: 'hidden 4' });
    await Promise.resolve();

    const { history } = inspector.getSnapshot();
    expect(
      transitions(inspector).map(({ action, commandId, previousId }) => [
        action,
        commandId,
        previousId,
      ]),
    ).toEqual([
      ['enqueued', first.id, undefined],
      ['compacted', first.id, undefined],
      ['edited', first.id, undefined],
      ['dispatched', first.id, undefined],
      ['failed', first.id, undefined],
      ['edited', edited.id, first.id],
    ]);
    expect(JSON.stringify(history)).not.toContain('hidden');
  });

  it('records the server ID before the completion that brought it', async () => {
    const { engine, inspector, connectivity } = setup({ mode: 'manual' });
    engine.define({
      type: 'sites.create',
      subject: ({ id }: { id: string }) => ({ entity: 'site', id }),
      serverId: (site: { id: string }) => site.id,
      execute: () => ({ id: '42' }),
    });
    await engine.enqueue('sites.create', { id: 'tmp-1' });
    connectivity.set('online');
    await engine.sync();
    await Promise.resolve();

    expect(inspector.getSnapshot().history).toMatchObject([
      { action: 'enqueued' },
      { action: 'dispatched' },
      {
        action: 'server-id-assigned',
        entity: 'site',
        localId: 'tmp-1',
        serverId: '42',
      },
      { action: 'completed' },
    ]);
  });

  it('keeps at most 200 metadata events and stops observing after disposal', async () => {
    const { engine, inspector, connectivity } = setup({ mode: 'manual' });
    engine.define({ type: 'save', execute: () => undefined });
    for (let index = 0; index < 101; index++) {
      const command = await engine.enqueue('save', { private: 'hidden' });
      await inspector.discard(command.id);
    }
    const snapshot = inspector.getSnapshot();
    expect(snapshot.history).toHaveLength(200);
    expect(snapshot.history.at(0)?.sequence).toBe(3);
    expect(JSON.stringify(snapshot.history)).not.toContain('hidden');

    inspector.dispose();
    connectivity.set('online');
    await engine.enqueue('unknown', {});
    expect(inspector.getSnapshot()).toBe(snapshot);
  });
});
