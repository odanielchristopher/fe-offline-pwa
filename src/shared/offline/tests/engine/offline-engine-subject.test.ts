import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CommandDiscardedError,
  MemoryStorage,
  OfflineEngine,
  type Command,
  type CommandSubject,
  type OfflineEngineOptions,
} from '../../index';
import { FakeNetwork } from '../connectivity/fake-network';

const engines: OfflineEngine[] = [];
afterEach(() => engines.splice(0).forEach((engine) => engine.dispose()));

function setup(
  storage = new MemoryStorage(),
  order: NonNullable<OfflineEngineOptions['sync']>['order'] = 'lanes',
) {
  const connectivity = new FakeNetwork('online');
  const engine = new OfflineEngine({
    storage,
    connectivity,
    sync: { mode: 'manual', order },
  });
  engines.push(engine);
  return { engine, storage, connectivity };
}

type Answer = { uid: string; value: string };
const subject = ({ uid }: Answer) => ({ entity: 'visit', id: uid });

function stored(id: string, sequence: number, fields: Partial<Command> = {}) {
  return {
    id,
    type: 'visits.answer',
    payload: { uid: '42', value: id },
    status: 'pending',
    attempts: 0,
    createdAt: 1,
    sequence,
    ...fields,
  } satisfies Command;
}

async function seed(...commands: Command[]) {
  const storage = new MemoryStorage();
  for (const command of commands) {
    await storage.set('commands', command.id, command);
  }
  return storage;
}

describe('OfflineEngine subjects', () => {
  it('stores the subject and orders by the lane derived from it', async () => {
    const { engine, storage, connectivity } = setup();
    connectivity.set('offline');
    const execute = vi.fn().mockRejectedValueOnce(new Error('Rejected'));
    engine.define({ type: 'visits.answer', subject, execute });
    const first = await engine.enqueue('visits.answer', {
      uid: '42',
      value: 'one',
    });
    await engine.enqueue('visits.answer', { uid: '42', value: 'two' });
    await engine.enqueue('visits.answer', { uid: '77', value: 'three' });
    expect(await storage.get('commands', first.id)).toMatchObject({
      subject: { entity: 'visit', id: '42' },
      lane: 'visit:42',
    });

    connectivity.set('online');
    await engine.sync();
    // The failure holds visit 42 only.
    expect(execute.mock.calls.map(([payload]) => payload.value)).toEqual([
      'one',
      'three',
    ]);
  });

  it('keeps one queue in global FIFO, whatever the subject', async () => {
    const { engine } = setup(undefined, 'fifo');
    const execute = vi.fn().mockRejectedValueOnce(new Error('Rejected'));
    engine.define({ type: 'visits.answer', subject, execute });
    // The first write reaches an empty queue and is sent at once.
    await engine.enqueue('visits.answer', { uid: '42', value: 'one' });
    await engine.enqueue('visits.answer', { uid: '77', value: 'two' });
    await engine.sync();
    expect(execute).toHaveBeenCalledTimes(1);
    expect(engine.inspect().lanes).toHaveLength(1);
  });

  it('rejects a write with an invalid subject and stores nothing', async () => {
    const { engine, storage } = setup();
    engine.define({
      type: 'visits.answer',
      subject: () => ({ entity: 'visit', id: 42 as unknown as string }),
      execute: vi.fn(),
    });
    await expect(engine.enqueue('visits.answer', {})).rejects.toThrow(
      'non-empty string',
    );
    expect(await storage.list('commands')).toEqual([]);
  });

  it('gives older records a subject and keeps the lane they already have', async () => {
    const storage = await seed(
      stored('with-lane', 1, { lane: 'old-lane' }),
      stored('without', 2),
    );
    const { engine } = setup(storage);
    engine.define({ type: 'visits.answer', subject, execute: vi.fn() });
    await engine.restore();

    const id = { entity: 'visit', id: '42' };
    expect(await storage.get('commands', 'with-lane')).toMatchObject({
      subject: id,
      lane: 'old-lane',
    });
    expect(await storage.get('commands', 'without')).toMatchObject({
      subject: id,
      lane: 'visit:42',
    });
  });

  it('derives a missing subject from the migrated payload and keeps a stored one', async () => {
    const kept = { entity: 'visit', id: 'kept' };
    const storage = await seed(
      stored('missing', 1, { payload: { visit: '42' } }),
      stored('present', 2, {
        payload: { visit: '42' },
        subject: kept,
        lane: 'visit:kept',
      }),
    );
    const { engine } = setup(storage);
    engine.define({
      type: 'visits.answer',
      version: 2,
      migrate: { 1: (old: { visit: string }) => ({ uid: old.visit }) },
      subject: ({ uid }: { uid: string }) => ({ entity: 'visit', id: uid }),
      execute: vi.fn(),
    });
    await engine.restore();
    expect(engine.queue.get('missing')?.subject?.id).toBe('42');
    expect(engine.queue.get('present')).toMatchObject({
      version: 2,
      subject: kept,
      lane: 'visit:kept',
    });
  });

  it('holds a command until its type is declared and its lane is stored', async () => {
    const { engine } = setup(await seed(stored('late', 1)));
    await engine.restore();
    engine.define({ type: 'visits.answer', subject, execute: vi.fn() });
    expect(engine.inspect().commands[0]?.eligibility).toEqual({
      state: 'waiting-for-lane',
    });
    await vi.waitFor(() =>
      expect(engine.queue.get('late')?.lane).toBe('visit:42'),
    );
  });

  it('fails only the stored command whose address cannot be derived', async () => {
    const storage = await seed(
      stored('broken', 1, { payload: null }),
      stored('good', 2),
    );
    const { engine } = setup(storage);
    const execute = vi.fn();
    engine.define({ type: 'visits.answer', subject, execute });
    await engine.restore();
    expect(engine.queue.get('broken')).toMatchObject({
      status: 'failed',
      lastError: { kind: 'permanent' },
    });
    expect(engine.queue.get('good')?.lane).toBe('visit:42');
    await engine.sync();
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('does not select the lane again for a command that has one', async () => {
    const lane = vi.fn(() => 'new');
    const { engine } = setup(await seed(stored('a', 1, { lane: 'old' })));
    engine.define({ type: 'visits.answer', lane, execute: vi.fn() });
    await engine.restore();
    expect(lane).not.toHaveBeenCalled();
    expect(engine.queue.get('a')?.lane).toBe('old');
  });
});

describe('OfflineEngine queries and discards by subject', () => {
  const visit = (id: string): CommandSubject => ({ entity: 'visit', id });

  /** Visit 42 has commands 1 and 3, visit 77 has 2, and 4 has no subject. */
  async function queued() {
    const storage = await seed(
      stored('1', 1, { subject: visit('42'), lane: 'visit:42' }),
      stored('2', 2, { subject: visit('77'), lane: 'visit:77' }),
      stored('3', 3, { subject: visit('42'), lane: 'visit:42' }),
      stored('4', 4, { type: 'other' }),
    );
    const mounted = setup(storage);
    await mounted.engine.restore();
    return mounted;
  }
  const ids = (commands: readonly Command[]) => commands.map(({ id }) => id);

  it('lists by subject or entity, even before the types are declared', async () => {
    const { engine } = await queued();
    expect(ids(engine.commandsOf(visit('42')))).toEqual(['1', '3']);
    expect(ids(engine.commandsOf({ entity: 'visit' }))).toEqual([
      '1',
      '2',
      '3',
    ]);
    expect(engine.commandsOf(visit('99'))).toEqual([]);
    expect(engine.commandsOf({ entity: 'user' })).toEqual([]);
  });

  it('discards one subject from the last to the first', async () => {
    const { engine, storage } = await queued();
    const discarded: string[] = [];
    engine.subscribe((event) => {
      if (event.type === 'discarded') discarded.push(event.command.id);
    });
    await expect(engine.discardSubject(visit('42'))).resolves.toEqual({
      discarded: ['1', '3'],
      sending: [],
    });
    expect(discarded).toEqual(['3', '1']);
    expect(ids(await storage.list<Command>('commands'))).toEqual(['2', '4']);
  });

  it('keeps the first commands when an interruption stops the discard', async () => {
    const { engine, storage } = await queued();
    const remove = storage.delete.bind(storage);
    vi.spyOn(storage, 'delete').mockImplementation((collection, key) =>
      key === '1'
        ? Promise.reject(new Error('Closed'))
        : remove(collection, key),
    );
    await expect(engine.discardSubject(visit('42'))).rejects.toThrow('Closed');
    expect(ids(engine.commandsOf(visit('42')))).toEqual(['1']);
  });

  it('leaves a command being sent, reports it and rejects the other sender', async () => {
    const { engine } = setup();
    let finish!: () => void;
    const execute = vi.fn(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    engine.define({ type: 'visits.answer', subject, execute });
    // The first write reaches an empty queue and is sent at once.
    const first = await engine.enqueue('visits.answer', {
      uid: '42',
      value: 'one',
    });
    const second = engine.send('visits.answer', { uid: '42', value: 'two' });
    const rejected = expect(second).rejects.toThrow(CommandDiscardedError);
    await vi.waitFor(() => expect(execute).toHaveBeenCalled());
    await vi.waitFor(() => expect(engine.queue.list()).toHaveLength(2));
    const follower = engine.queue.list()[1]!;

    await expect(engine.discardSubject(visit('42'))).resolves.toEqual({
      discarded: [follower.id],
      sending: [first.id],
    });
    await rejected;
    finish();
    await vi.waitFor(() => expect(engine.queue.list()).toEqual([]));
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('refuses a discard without an id instead of erasing the whole entity', async () => {
    const { engine } = await queued();
    await expect(
      engine.discardSubject({ entity: 'visit' } as CommandSubject),
    ).rejects.toThrow('non-empty string');
    expect(engine.queue.list()).toHaveLength(4);
  });
});
