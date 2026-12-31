import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  MemoryStorage,
  OfflineEngine,
  type Command,
  type OfflineEngineOptions,
} from '../../index';
import { FakeNetwork } from '../connectivity/fake-network';

const engines: OfflineEngine[] = [];
afterEach(() => {
  engines.splice(0).forEach((engine) => engine.dispose());
  vi.useRealTimers();
});

type Site = { id: string; name: string };
type Visit = { uid: string; siteId: string };

/** An offline engine with sites, and visits that depend on their site. */
function setup(options: Partial<OfflineEngineOptions> = {}) {
  const connectivity = new FakeNetwork('offline');
  const engine = new OfflineEngine({
    storage: new MemoryStorage(),
    connectivity,
    sync: { mode: 'manual', order: 'lanes' },
    ...options,
  });
  engines.push(engine);
  const sent: string[] = [];
  const saveSite = vi.fn(async ({ name }: Site) => void sent.push(name));
  engine.define({
    type: 'sites.save',
    subject: ({ id }: Site) => ({ entity: 'site', id }),
    execute: saveSite,
  });
  const visits = {
    type: 'visits.create',
    subject: ({ uid }: Visit) => ({ entity: 'visit', id: uid }),
    dependsOn: ({ siteId }: Visit) => [{ entity: 'site', id: siteId }],
    execute: async ({ uid }: Visit) => void sent.push(uid),
  };
  const defineVisits = () => engine.define(visits);
  const state = (id: string) =>
    engine.inspect().commands.find(({ command }) => command.id === id)
      ?.eligibility;
  return { engine, connectivity, sent, saveSite, defineVisits, state };
}

const site = (name: string, id = 'tmp-1'): Site => ({ id, name });
const visit = (uid: string, siteId = 'tmp-1'): Visit => ({ uid, siteId });

function stored(id: string, sequence: number, fields: Partial<Command>) {
  return {
    id,
    type: 'visits.create',
    payload: visit(id),
    status: 'pending',
    attempts: 0,
    createdAt: Date.now(),
    sequence,
    ...fields,
  } satisfies Command;
}

describe('OfflineEngine dependencies by lanes', () => {
  it('stores the records and shows which command holds it', async () => {
    const { engine, defineVisits, state } = setup();
    defineVisits();
    const created = await engine.enqueue('sites.save', site('new'));
    const waiting = await engine.enqueue('visits.create', visit('v'));
    const free = await engine.enqueue('visits.create', visit('w', '42'));

    expect(waiting.dependsOn).toEqual([
      { entity: 'site', id: 'tmp-1', upTo: created.sequence },
    ]);
    expect(state(waiting.id)).toEqual({
      state: 'waiting-for-dependency',
      blockerId: created.id,
    });
    expect(state(free.id)).toEqual({ state: 'offline' });
  });

  it('waits for a failed write and leaves when it is retried', async () => {
    const { engine, connectivity, sent, saveSite, defineVisits, state } =
      setup();
    defineVisits();
    saveSite.mockRejectedValueOnce(new Error('refused'));
    const created = await engine.enqueue('sites.save', site('new'));
    const { id } = await engine.enqueue('visits.create', visit('v'));
    await engine.enqueue('visits.create', visit('w', '42'));
    connectivity.set('online');
    await engine.sync();
    expect(sent).toEqual(['w']);
    expect(state(id)).toEqual({
      state: 'waiting-for-dependency',
      blockerId: created.id,
    });

    await engine.retry(created.id);
    await engine.sync();
    expect(sent).toEqual(['w', 'new', 'v']);
  });

  it('is not held by a write made after its content', async () => {
    const { engine, connectivity, saveSite, sent, defineVisits } = setup();
    defineVisits();
    await engine.enqueue('visits.create', visit('v', '42'));
    saveSite.mockRejectedValueOnce(new Error('refused'));
    await engine.enqueue('sites.save', site('renamed', '42'));
    connectivity.set('online');
    await engine.sync();
    expect(sent).toEqual(['v']);
  });

  it('never shares a batch with what it depends on', async () => {
    const batches: string[][] = [];
    const { engine, connectivity, defineVisits } = setup({
      sync: {
        mode: 'manual',
        order: 'lanes',
        transport: {
          limit: 10,
          send: async (items) => {
            batches.push(items.map(({ command }) => command.type));
            return items.map(({ command }) => ({
              id: command.id,
              status: 'success' as const,
              result: null,
            }));
          },
        },
      },
    });
    defineVisits();
    await engine.enqueue('sites.save', site('new'));
    await engine.enqueue('visits.create', visit('v'));
    await engine.enqueue('visits.create', visit('w'));
    connectivity.set('online');
    await engine.sync();
    expect(batches).toEqual([
      ['sites.save'],
      ['visits.create', 'visits.create'],
    ]);
  });

  it('fills the dependencies of commands stored before the declaration', async () => {
    const storage = new MemoryStorage();
    await storage.set(
      'commands',
      'a',
      stored('a', 1, {
        type: 'sites.save',
        payload: site('new'),
        status: 'failed',
      }),
    );
    await storage.set(
      'commands',
      'b',
      stored('b', 2, {
        lane: 'visit:b',
        subject: { entity: 'visit', id: 'b' },
      }),
    );
    const { engine, connectivity, sent, defineVisits, state } = setup({
      storage,
    });
    connectivity.set('online');
    await engine.restore();
    defineVisits();
    expect(state('b')).toEqual({ state: 'waiting-for-lane' });
    await engine.sync();
    expect(sent).toEqual([]);
    expect(await storage.get('commands', 'b')).toMatchObject({
      dependsOn: [{ entity: 'site', id: 'tmp-1', upTo: 1 }],
    });
    expect(state('b')).toEqual({
      state: 'waiting-for-dependency',
      blockerId: 'a',
    });
  });

  it('rejects a write whose dependencies are not subjects', async () => {
    const { engine, defineVisits } = setup();
    defineVisits();
    await expect(
      engine.enqueue('visits.create', { uid: 'v' }),
    ).rejects.toBeInstanceOf(TypeError);
    expect(engine.queue.list()).toEqual([]);
  });

  it('fails, instead of discarding, an expired command others depend on', async () => {
    vi.useFakeTimers({ now: 0 });
    const { engine, defineVisits, state } = setup();
    engine.define({
      type: 'sites.draft',
      subject: ({ id }: Site) => ({ entity: 'site', id }),
      expiry: { maxAgeMs: 1_000, action: 'discard' },
      execute: () => undefined,
    });
    defineVisits();
    const needed = await engine.enqueue('sites.draft', site('needed'));
    const alone = await engine.enqueue('sites.draft', site('alone', 'tmp-2'));
    const { id } = await engine.enqueue('visits.create', visit('v'));
    await vi.advanceTimersByTimeAsync(1_000);

    expect(engine.queue.get(needed.id)?.lastError?.kind).toBe('expired');
    expect(engine.queue.get(alone.id)).toBeUndefined();
    expect(state(id)).toMatchObject({ blockerId: needed.id });
  });

  it('fails, instead of discarding, a retired command others depend on', async () => {
    const storage = new MemoryStorage();
    const old = { type: 'sites.old', payload: site('old') };
    const subject = { entity: 'site', id: 'tmp-1' };
    await storage.set(
      'commands',
      'a',
      stored('a', 1, { ...old, subject, lane: 'site:tmp-1' }),
    );
    await storage.set(
      'commands',
      'b',
      stored('b', 2, {
        subject: { entity: 'visit', id: 'b' },
        lane: 'visit:b',
        dependsOn: [{ ...subject, upTo: 1 }],
      }),
    );
    const { engine } = setup({
      storage,
      retiredTypes: { 'sites.old': 'discard' },
    });
    await engine.restore();
    expect(engine.queue.get('a')?.status).toBe('failed');
  });
});

/** Assigns a site to a visit, so the site waits for the visit. */
type Assignment = { id: string; uid: string };

describe('OfflineEngine dependencies of an edited command', () => {
  it('waits for a record created after it, in the same position', async () => {
    const { engine, connectivity, sent, defineVisits, state } = setup();
    defineVisits();
    const { id, sequence } = await engine.enqueue(
      'visits.create',
      visit('v', '42'),
    );
    const created = await engine.enqueue('sites.save', site('new'));

    const edited = await engine.edit(id, visit('v'));
    expect(edited).toMatchObject({
      sequence,
      dependsOn: [{ entity: 'site', id: 'tmp-1', upTo: created.sequence }],
    });
    expect(state(id)).toEqual({
      state: 'waiting-for-dependency',
      blockerId: created.id,
    });
    connectivity.set('online');
    await engine.sync();
    expect(sent).toEqual(['new', 'v']);
  });

  it('stops waiting for a record it no longer names', async () => {
    const { engine, defineVisits, state } = setup();
    defineVisits();
    await engine.enqueue('sites.save', site('new'));
    const { id } = await engine.enqueue('visits.create', visit('v'));
    await engine.edit(id, visit('v', '42'));
    expect(state(id)).toEqual({ state: 'offline' });
  });

  it('is not held by newer writes of a record it already named', async () => {
    const { engine, defineVisits, state } = setup();
    defineVisits();
    const { id } = await engine.enqueue('visits.create', visit('v', '42'));
    await engine.enqueue('sites.save', site('renamed', '42'));
    await engine.edit(id, { ...visit('v', '42'), note: 'late' } as Visit);
    expect(state(id)).toEqual({ state: 'offline' });
  });

  it('rejects, changing nothing, an edit that would wait for itself', async () => {
    const { engine, defineVisits } = setup();
    defineVisits();
    engine.define({
      type: 'sites.assign',
      subject: ({ id }: Assignment) => ({ entity: 'site', id }),
      dependsOn: ({ uid }: Assignment) => [{ entity: 'visit', id: uid }],
      execute: () => undefined,
    });
    const before = await engine.enqueue('visits.create', visit('v', '42'));
    await engine.enqueue('sites.assign', { id: 'tmp-1', uid: 'v' });
    await expect(engine.edit(before.id, visit('v'))).rejects.toThrow(
      'would wait for a command that waits for it',
    );
    expect(engine.queue.get(before.id)).toEqual(before);
  });
});

describe('OfflineEngine dependencies of a compacted command', () => {
  type Plan = { uid: string; siteId: string };
  const plan = {
    type: 'visits.plan',
    subject: ({ uid }: Plan) => ({ entity: 'visit', id: uid }),
    dependsOn: ({ siteId }: Plan) => [{ entity: 'site', id: siteId }],
    compact: 'latest' as const,
    execute: () => undefined,
  };

  it('takes the dependencies of the joined content', async () => {
    const { engine, state } = setup();
    engine.define(plan);
    const { id } = await engine.enqueue('visits.plan', visit('v', '42'));
    const created = await engine.enqueue('sites.save', site('new'));
    const joined = await engine.enqueue('visits.plan', visit('v'));
    expect(joined.id).toBe(id);
    expect(state(id)).toMatchObject({ blockerId: created.id });
  });

  it('keeps the write apart when joining would make it wait for itself', async () => {
    const { engine, state } = setup();
    engine.define(plan);
    engine.define({
      type: 'sites.assign',
      subject: ({ id }: Assignment) => ({ entity: 'site', id }),
      dependsOn: ({ uid }: Assignment) => [{ entity: 'visit', id: uid }],
      execute: () => undefined,
    });
    const first = await engine.enqueue('visits.plan', visit('v', '42'));
    await engine.enqueue('sites.assign', { id: 'tmp-1', uid: 'v' });
    const second = await engine.enqueue('visits.plan', visit('v'));
    expect(second.id).not.toBe(first.id);
    expect(engine.queue.get(first.id)).toEqual(first);
    expect(state(first.id)).toEqual({ state: 'offline' });
  });
});

describe('OfflineEngine dependencies in FIFO', () => {
  it('relies on the order of the queue', async () => {
    const { engine, connectivity, sent, defineVisits, state } = setup({
      sync: { mode: 'manual' },
    });
    defineVisits();
    const created = await engine.enqueue('sites.save', site('new'));
    const { id } = await engine.enqueue('visits.create', visit('v'));
    expect(state(id)).toEqual({ state: 'queued', blockerId: created.id });
    connectivity.set('online');
    await engine.sync();
    expect(sent).toEqual(['new', 'v']);
  });

  it('refuses an edit that depends on a command behind it', async () => {
    const { engine, defineVisits } = setup({ sync: { mode: 'manual' } });
    defineVisits();
    const before = await engine.enqueue('visits.create', visit('v', '42'));
    const created = await engine.enqueue('sites.save', site('new'));
    await expect(engine.edit(before.id, visit('v'))).rejects.toThrow(
      `cannot depend on site "tmp-1": in FIFO order, command "${created.id}" is sent after it`,
    );
    expect(engine.queue.get(before.id)).toEqual(before);
  });

  it('accepts an edit when only newer writes follow a record it named', async () => {
    const { engine, connectivity, sent, defineVisits } = setup({
      sync: { mode: 'manual' },
    });
    defineVisits();
    const { id } = await engine.enqueue('visits.create', visit('v', '42'));
    await engine.enqueue('sites.save', site('renamed', '42'));
    await engine.edit(id, visit('v', '42'));
    connectivity.set('online');
    await engine.sync();
    expect(sent).toEqual(['v', 'renamed']);
  });
});
