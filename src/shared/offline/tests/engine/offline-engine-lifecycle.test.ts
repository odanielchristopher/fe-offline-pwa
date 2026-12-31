import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CommandExpiredError,
  CommandMigrationError,
  MemoryStorage,
  OfflineEngine,
  type Command,
  type EngineEvent,
  type OfflineEngineOptions,
} from '../../index';
import { FakeNetwork } from '../connectivity/fake-network';

const engines: OfflineEngine[] = [];
afterEach(() => engines.splice(0).forEach((engine) => engine.dispose()));

function setup(options: Partial<OfflineEngineOptions> = {}) {
  let sequence = 0;
  const storage = options.storage ?? new MemoryStorage();
  const connectivity = new FakeNetwork('online');
  const engine = new OfflineEngine({
    storage,
    connectivity,
    sync: { mode: 'manual' },
    generateId: () => `new-${++sequence}`,
    ...options,
  });
  const events: EngineEvent[] = [];
  engine.subscribe((event) => events.push(event));
  engines.push(engine);
  return { engine, storage, connectivity, events };
}

/** A record written by an older build, before the field existed. */
function legacy(id: string, sequence: number, payload: unknown): Command {
  return {
    id,
    type: 'users.create',
    payload,
    status: 'pending',
    attempts: 0,
    createdAt: 1_000,
    sequence,
  };
}

type V1 = { name: string };
type V2 = { first: string; last: string };

const splitName = (old: V1): V2 => {
  const [first = '', last = ''] = old.name.split(' ');
  return { first, last };
};

describe('OfflineEngine payload versions', () => {
  it('records the declared version, and version 1 for an undeclared type', async () => {
    const { engine } = setup();
    engine.define({ type: 'users.create', version: 2, execute: vi.fn() });

    expect((await engine.enqueue('users.create', {})).version).toBe(2);
    expect((await engine.enqueue('other', {})).version).toBe(1);
  });

  it('migrates restored records in place, keeping identity, and sends the new format', async () => {
    const storage = new MemoryStorage();
    await storage.set('commands', 'old-1', {
      ...legacy('old-1', 4, { name: 'Ana Lima' }),
      lane: 'user-1',
    });
    const { engine, events } = setup({ storage });
    const execute = vi.fn();
    engine.define({
      type: 'users.create',
      version: 2,
      migrate: { 1: splitName },
      execute,
    });

    await engine.restore();
    const migrated: Command = {
      ...legacy('old-1', 4, { first: 'Ana', last: 'Lima' }),
      lane: 'user-1',
      version: 2,
    };
    expect(await storage.get('commands', 'old-1')).toEqual(migrated);
    expect(events).toContainEqual({
      type: 'migrated',
      command: migrated,
      fromType: 'users.create',
      fromVersion: 1,
    });

    await engine.sync();
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      { first: 'Ana', last: 'Lima' },
      expect.objectContaining({ commandId: 'old-1' }),
    );
  });

  it('migrates when the type is declared after restoration, then reports it available', async () => {
    const storage = new MemoryStorage();
    await storage.set('commands', 'old-1', legacy('old-1', 1, { name: 'A B' }));
    const { engine, events } = setup({ storage });
    await engine.restore();
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'waitingForHandler',
        reason: 'missing-type',
      }),
    );

    const execute = vi.fn();
    engine.define({
      type: 'users.create',
      version: 2,
      migrate: { 1: splitName },
      execute,
    });
    await vi.waitFor(() =>
      expect(events.map(({ type }) => type)).toContain('handlerAvailable'),
    );
    const types = events.map(({ type }) => type);
    expect(types.indexOf('migrated')).toBeLessThan(
      types.indexOf('handlerAvailable'),
    );

    await engine.sync();
    expect(execute).toHaveBeenCalledWith(
      { first: 'A', last: 'B' },
      expect.objectContaining({ commandId: 'old-1' }),
    );
  });

  it('turns a failing migration into a visible terminal failure that holds the queue', async () => {
    const storage = new MemoryStorage();
    await storage.set('commands', 'old-1', legacy('old-1', 1, { name: 'A B' }));
    await storage.set('commands', 'old-2', {
      ...legacy('old-2', 2, { first: 'C', last: 'D' }),
      version: 2,
    });
    const { engine, events } = setup({ storage });
    const execute = vi.fn();
    engine.define({
      type: 'users.create',
      version: 2,
      migrate: {
        1: () => {
          throw new Error('name is required');
        },
      },
      execute,
    });

    await engine.restore();
    await engine.sync();
    expect(execute).not.toHaveBeenCalled();
    const failed = engine.queue.get('old-1');
    expect(failed).toMatchObject({
      status: 'failed',
      payload: { name: 'A B' },
      lastError: {
        name: 'CommandMigrationError',
        kind: 'permanent',
        message: expect.stringContaining('name is required'),
      },
    });
    expect(failed?.version).toBeUndefined();
    expect(events).toContainEqual({
      type: 'failed',
      command: failed,
      error: expect.any(CommandMigrationError),
    });

    // Retrying runs the migration again instead of sending the old format.
    await engine.retry('old-1');
    await engine.sync();
    expect(execute).not.toHaveBeenCalled();
    expect(engine.queue.get('old-1')?.status).toBe('failed');
    expect(events.map(({ type }) => type).slice(-3)).toEqual([
      'reopened',
      'failed',
      'syncCompleted',
    ]);

    await engine.discard('old-1');
    await engine.sync();
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      { first: 'C', last: 'D' },
      expect.objectContaining({ commandId: 'old-2' }),
    );
  });

  it('fails a record whose chain has a missing step and rejects its sender', async () => {
    const { engine } = setup();
    const sent = engine.send('users.create', { name: 'A B' });
    await vi.waitFor(() => expect(engine.queue.list()).toHaveLength(1));
    engine.define({
      type: 'users.create',
      version: 3,
      migrate: { 2: (payload: V2) => payload },
      execute: vi.fn(),
    });

    await expect(sent).rejects.toThrow('no migration is declared');
    expect(engine.queue.list()[0]).toMatchObject({ status: 'failed' });
  });

  it('keeps a record from newer code waiting, unchanged, until a compatible version exists', async () => {
    const storage = new MemoryStorage();
    const newer = {
      ...legacy('new-1', 1, { first: 'A', last: 'B' }),
      version: 3,
    };
    await storage.set('commands', 'new-1', newer);
    const { engine, events } = setup({ storage });
    const execute = vi.fn();
    engine.define({ type: 'users.create', version: 2, execute });

    await engine.restore();
    await engine.sync();
    expect(execute).not.toHaveBeenCalled();
    expect(engine.queue.getSnapshot().waitingForHandler).toEqual([newer]);
    expect(await storage.get('commands', 'new-1')).toEqual(newer);
    expect(events).toContainEqual({
      type: 'waitingForHandler',
      command: newer,
      reason: 'newer-version',
    });
    expect(engine.inspect().commands[0]?.eligibility).toEqual({
      state: 'waiting-for-handler',
      reason: 'newer-version',
    });

    const strict = setup({ storage, missingHandler: 'strict' }).engine;
    strict.define({ type: 'users.create', version: 2, execute });
    await expect(strict.restore()).rejects.toThrow('users.create');
  });
});

describe('OfflineEngine renamed and retired types', () => {
  it('rewrites a former type as the new one, then migrates and sends it', async () => {
    const storage = new MemoryStorage();
    await storage.set('commands', 'old-1', {
      ...legacy('old-1', 1, { name: 'A B' }),
      type: 'users.add',
    });
    const { engine, events } = setup({ storage });
    await engine.restore();
    expect(engine.queue.getSnapshot().waitingForHandler).toHaveLength(1);

    const execute = vi.fn();
    engine.define({
      type: 'users.create',
      replaces: ['users.add'],
      version: 2,
      migrate: { 1: splitName },
      execute,
    });
    await vi.waitFor(() =>
      expect(events.map(({ type }) => type)).toContain('handlerAvailable'),
    );
    const renamed: Command = {
      ...legacy('old-1', 1, { first: 'A', last: 'B' }),
      version: 2,
    };
    expect(await storage.get('commands', 'old-1')).toEqual(renamed);
    expect(events).toContainEqual({
      type: 'migrated',
      command: renamed,
      fromType: 'users.add',
      fromVersion: 1,
    });

    await engine.sync();
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      { first: 'A', last: 'B' },
      expect.objectContaining({ commandId: 'old-1' }),
    );
  });

  it('renames at restoration when the new type is already declared, even in strict mode', async () => {
    const storage = new MemoryStorage();
    await storage.set('commands', 'old-1', {
      ...legacy('old-1', 1, 'x'),
      type: 'users.add',
    });
    const { engine } = setup({ storage, missingHandler: 'strict' });
    const execute = vi.fn();
    engine.define({ type: 'users.create', replaces: ['users.add'], execute });

    await engine.restore();
    expect(engine.queue.get('old-1')?.type).toBe('users.create');
    await engine.sync();
    expect(execute).toHaveBeenCalledOnce();
  });

  it('discards or fails stored commands of retired types at restoration', async () => {
    const storage = new MemoryStorage();
    await storage.set('commands', 'a', {
      ...legacy('a', 1, 'x'),
      type: 'users.export',
    });
    await storage.set('commands', 'b', legacy('b', 2, 'y'));
    await storage.set('commands', 'c', {
      ...legacy('c', 3, 'z'),
      type: 'users.archive',
    });
    const { engine, events } = setup({
      storage,
      missingHandler: 'strict',
      retiredTypes: { 'users.archive': 'discard', 'users.export': 'fail' },
    });
    const execute = vi.fn();
    engine.define({ type: 'users.create', execute });

    await engine.restore();
    expect(await storage.get('commands', 'c')).toBeUndefined();
    const failed = engine.queue.get('a');
    expect(failed).toMatchObject({
      status: 'failed',
      lastError: { name: 'CommandRetiredError', kind: 'permanent' },
    });
    expect(events).toEqual(
      expect.arrayContaining([
        {
          type: 'retired',
          command: expect.objectContaining({ id: 'c' }),
          action: 'discard',
        },
        { type: 'retired', command: failed, action: 'fail' },
      ]),
    );
    expect(events.map(({ type }) => type)).not.toContain('waitingForHandler');

    // A retired failure holds the FIFO queue until it is discarded.
    await engine.sync();
    expect(execute).not.toHaveBeenCalled();
    await expect(engine.retry('a')).rejects.toThrow('can only be discarded');
    await engine.discard('a');
    await engine.sync();
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      'y',
      expect.objectContaining({ commandId: 'b' }),
    );
  });

  it('fails instead of discarding when later commands share the lane', async () => {
    const storage = new MemoryStorage();
    const retired = (id: string, sequence: number, lane: string) => ({
      ...legacy(id, sequence, id),
      type: 'users.archive',
      lane,
    });
    await storage.set('commands', 'a1', retired('a1', 1, 'a'));
    await storage.set('commands', 'a2', {
      ...legacy('a2', 2, 'a2'),
      lane: 'a',
    });
    await storage.set('commands', 'b1', retired('b1', 3, 'b'));
    await storage.set('commands', 'b2', retired('b2', 4, 'b'));
    await storage.set('commands', 'c1', {
      ...legacy('c1', 5, 'c1'),
      lane: 'c',
    });
    const { engine, events } = setup({
      storage,
      sync: { mode: 'manual', order: 'lanes' },
      retiredTypes: { 'users.archive': 'discard' },
    });
    const execute = vi.fn();
    engine.define({ type: 'users.create', execute });

    await engine.restore();
    expect(engine.queue.list().map(({ id, status }) => [id, status])).toEqual([
      ['a1', 'failed'],
      ['a2', 'pending'],
      ['c1', 'pending'],
    ]);
    expect(
      events.flatMap((event) =>
        event.type === 'retired' ? [[event.command.id, event.action]] : [],
      ),
    ).toEqual([
      ['b2', 'discard'],
      ['b1', 'discard'],
      ['a1', 'fail'],
    ]);

    await engine.sync();
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      'c1',
      expect.objectContaining({ commandId: 'c1' }),
    );
  });
  it('keeps a retired command when a later one may still join its lane', async () => {
    const storage = new MemoryStorage();
    await storage.set('commands', 'r1', {
      ...legacy('r1', 1, 'r1'),
      type: 'users.archive',
      lane: 'a',
    });
    // Written before its type was declared: its lane is not known yet.
    await storage.set('commands', 'u1', {
      ...legacy('u1', 2, 'u1'),
      type: 'users.import',
    });
    const { engine } = setup({
      storage,
      sync: { mode: 'manual', order: 'lanes' },
      retiredTypes: { 'users.archive': 'discard' },
    });

    await engine.restore();

    expect(engine.queue.list().map(({ id, status }) => [id, status])).toEqual([
      ['r1', 'failed'],
      ['u1', 'pending'],
    ]);
  });

  it('rejects new commands of a retired type and an invalid action', async () => {
    const { engine } = setup({ retiredTypes: { 'users.archive': 'discard' } });
    await expect(engine.enqueue('users.archive', {})).rejects.toThrow(
      'is retired',
    );
    expect(() =>
      setup({
        retiredTypes: { x: 'remove' as unknown as 'discard' },
      }),
    ).toThrow(RangeError);
  });
});

describe('OfflineEngine expiry', () => {
  afterEach(() => vi.useRealTimers());

  it('discards a lone expired command at restoration and rejects nothing else', async () => {
    vi.useFakeTimers({ now: 10_000 });
    const storage = new MemoryStorage();
    await storage.set('commands', 'old', legacy('old', 1, 'x'));
    const { engine, events } = setup({
      storage,
      expiry: { maxAgeMs: 1_000, action: 'discard' },
    });
    engine.define({ type: 'users.create', execute: vi.fn() });

    await engine.restore();
    expect(engine.queue.list()).toEqual([]);
    expect(events).toContainEqual({
      type: 'expired',
      command: expect.objectContaining({ id: 'old' }),
      action: 'discard',
    });
  });

  it('expires at the deadline, fails a head with followers and refuses to retry it', async () => {
    vi.useFakeTimers({ now: 0 });
    const { engine, connectivity, events } = setup({
      expiry: { maxAgeMs: 1_000, action: 'discard' },
    });
    const execute = vi.fn();
    engine.define({ type: 'users.create', execute });
    connectivity.set('offline');
    const first = engine.send('users.create', 'first');
    first.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(500);
    await engine.enqueue('users.create', 'second');

    await vi.advanceTimersByTimeAsync(500);
    await expect(first).rejects.toBeInstanceOf(CommandExpiredError);
    const head = engine.queue.list()[0]!;
    expect(head).toMatchObject({
      status: 'failed',
      lastError: { name: 'CommandExpiredError', kind: 'expired' },
    });
    expect(events).toContainEqual({
      type: 'expired',
      command: head,
      action: 'fail',
    });
    expect(engine.canRetry(head.id)).toBe(false);
    await expect(engine.retry(head.id)).rejects.toThrow(
      'can only be edited or discarded',
    );

    // The follower expires at its own deadline; alone in the lane, it goes.
    await vi.advanceTimersByTimeAsync(500);
    expect(engine.queue.list().map(({ payload }) => payload)).toEqual([
      'first',
    ]);
    await engine.discard(head.id);
    expect(engine.queue.list()).toEqual([]);
    expect(execute).not.toHaveBeenCalled();
  });

  it('does not retry a failure that outlived its validity (ADR-0013)', async () => {
    vi.useFakeTimers({ now: 0 });
    const { engine } = setup({
      expiry: { maxAgeMs: 1_000, action: 'discard' },
      classifyError: () => 'validation',
    });
    const execute = vi.fn(async () => {
      throw new Error('rejected');
    });
    engine.define({ type: 'users.create', execute });
    const command = await engine.enqueue('users.create', 'x');
    await engine.sync();
    expect(engine.queue.get(command.id)?.lastError?.kind).toBe('validation');
    expect(engine.canRetry(command.id)).toBe(true);

    await vi.advanceTimersByTimeAsync(1_000);
    // Failed commands do not expire, so it is still there as it was.
    expect(engine.queue.get(command.id)).toMatchObject({
      status: 'failed',
      lastError: { kind: 'validation' },
    });
    expect(engine.canRetry(command.id)).toBe(false);
    await expect(engine.retry(command.id)).rejects.toThrow(
      'older than its validity',
    );
    expect(engine.queue.get(command.id)?.status).toBe('failed');
    await engine.discard(command.id);
    expect(engine.queue.list()).toEqual([]);
  });

  it('expires before a pass and never during a send', async () => {
    vi.useFakeTimers({ now: 0 });
    const { engine } = setup({
      expiry: { maxAgeMs: 1_000, action: 'fail' },
    });
    let finish: (value: string) => void = () => undefined;
    const execute = vi.fn(
      () => new Promise<string>((resolve) => (finish = resolve)),
    );
    engine.define({
      type: 'users.create',
      execute,
      expiry: { maxAgeMs: 100, action: 'discard' },
    });
    await engine.enqueue('users.create', 'one');
    const pass = engine.sync();
    await vi.advanceTimersByTimeAsync(0);
    expect(execute).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(500);
    expect(engine.queue.list()).toHaveLength(1);
    finish('done');
    await pass;
    expect(engine.queue.list()).toEqual([]);

    await engine.enqueue('users.create', 'two');
    vi.setSystemTime(Date.now() + 200);
    await engine.sync();
    expect(execute).toHaveBeenCalledOnce();
    expect(engine.queue.list()).toEqual([]);
  });
});
