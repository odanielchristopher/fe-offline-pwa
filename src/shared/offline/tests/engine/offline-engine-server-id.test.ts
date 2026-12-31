import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  MemoryStorage,
  OfflineEngine,
  type EngineEvent,
  type OfflineEngineOptions,
} from '../../index';
import { FakeNetwork } from '../connectivity/fake-network';

const engines: OfflineEngine[] = [];
afterEach(() => {
  engines.splice(0).forEach((engine) => engine.dispose());
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

type Site = { id: string; name: string };
type Visit = { uid: string; siteId: string };
type Assignment = { id: string; uid: string };

const IDS = 'server-ids';
const tmpRecord = { entity: 'site', localId: 'tmp-1', serverId: '42' };

/** Sites whose server ID is 42, and visits that depend on their site. */
function setup(options: Partial<OfflineEngineOptions> = {}) {
  const storage = options.storage ?? new MemoryStorage();
  const connectivity = new FakeNetwork('offline');
  const engine = new OfflineEngine({
    storage,
    connectivity,
    sync: { mode: 'manual', order: 'lanes' },
    ...options,
  });
  engines.push(engine);
  const events: EngineEvent[] = [];
  engine.subscribe((event) => events.push(event));
  const sent: string[] = [];
  const createSite = vi.fn(async ({ name }: Site): Promise<unknown> => {
    sent.push(name);
    return { id: '42' };
  });
  engine.define({
    type: 'sites.create',
    subject: ({ id }: Site) => ({ entity: 'site', id }),
    serverId: (response) => (response as { id: string }).id,
    execute: createSite,
  });
  const renameSite = vi.fn(async ({ name }: Site) => void sent.push(name));
  engine.define({
    type: 'sites.rename',
    subject: ({ id }: Site) => ({ entity: 'site', id }),
    execute: renameSite,
  });
  engine.define({
    type: 'visits.create',
    subject: ({ uid }: Visit) => ({ entity: 'visit', id: uid }),
    dependsOn: ({ siteId }: Visit) => [{ entity: 'site', id: siteId }],
    execute: async ({ uid }: Visit) => void sent.push(uid),
  });
  const state = (id: string) =>
    engine.inspect().commands.find(({ command }) => command.id === id)
      ?.eligibility.state;
  return {
    engine,
    storage,
    connectivity,
    events,
    sent,
    createSite,
    renameSite,
    state,
  };
}

const site = (name: string, id = 'tmp-1'): Site => ({ id, name });
const visit = (uid: string, siteId = 'tmp-1'): Visit => ({ uid, siteId });

function developmentWarnings() {
  vi.stubEnv('NODE_ENV', 'development');
  return vi.spyOn(console, 'warn').mockImplementation(() => undefined);
}

describe('OfflineEngine server IDs', () => {
  it('stores the ID and announces it before the command completes', async () => {
    const { engine, storage, connectivity, events } = setup();
    await engine.enqueue('sites.create', site('new'));
    connectivity.set('online');
    await engine.sync();

    expect(await storage.list(IDS)).toEqual([tmpRecord]);
    const types = events.map(({ type }) => type);
    expect(types.indexOf('serverIdAssigned')).toBeGreaterThan(-1);
    expect(types.indexOf('serverIdAssigned')).toBeLessThan(
      types.indexOf('completed'),
    );
    expect(events).toContainEqual({ type: 'serverIdAssigned', ...tmpRecord });
  });

  it('releases the dependents while other writes of the record remain', async () => {
    const { engine, connectivity, sent, renameSite } = setup();
    renameSite.mockRejectedValueOnce(new Error('refused'));
    await engine.enqueue('sites.create', site('new'));
    await engine.enqueue('sites.rename', site('renamed'));
    await engine.enqueue('visits.create', visit('v'));
    connectivity.set('online');
    await engine.sync();
    expect(sent).toEqual(['new', 'v']);
  });

  it('keeps them released after a reload', async () => {
    const storage = new MemoryStorage();
    await storage.set(IDS, 'site:tmp-1', tmpRecord);
    const { engine, state } = setup({ storage });
    await engine.enqueue('sites.rename', site('renamed'));
    const { id } = await engine.enqueue('visits.create', visit('v'));
    expect(state(id)).toBe('offline');
  });

  it('accepts the ID of the device without an event', async () => {
    const { engine, storage, connectivity, events, createSite } = setup();
    createSite.mockResolvedValueOnce({ id: 'tmp-1' });
    await engine.enqueue('sites.create', site('new'));
    connectivity.set('online');
    await engine.sync();
    expect(await storage.list(IDS)).toEqual([
      { ...tmpRecord, serverId: 'tmp-1' },
    ]);
    expect(events.map(({ type }) => type)).not.toContain('serverIdAssigned');
  });

  it('keeps the first ID and warns about another', async () => {
    const warn = developmentWarnings();
    const { engine, storage, connectivity, events, createSite } = setup();
    await engine.enqueue('sites.create', site('one'));
    await engine.enqueue('sites.create', site('two'));
    createSite
      .mockResolvedValueOnce({ id: '42' })
      .mockResolvedValueOnce({ id: '43' });
    connectivity.set('online');
    await engine.sync();
    expect(await storage.list(IDS)).toEqual([tmpRecord]);
    expect(
      events.filter(({ type }) => type === 'serverIdAssigned'),
    ).toHaveLength(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('already has'));
  });

  it.each([
    ['throws', undefined, 'threw for site "tmp-1"'],
    ['returns no text', { id: 42 }, 'must return a non-empty string'],
  ])(
    'completes and warns when serverId %s',
    async (_case, response, message) => {
      const warn = developmentWarnings();
      const { engine, storage, connectivity, createSite } = setup();
      createSite.mockResolvedValueOnce(response);
      await engine.enqueue('sites.create', site('new'));
      connectivity.set('online');
      expect((await engine.sync()).completed).toHaveLength(1);
      expect(await storage.list(IDS)).toEqual([]);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining(message));
    },
  );

  it('sends the command again when the ID could not be stored', async () => {
    const storage = new MemoryStorage();
    const { engine, connectivity, createSite } = setup({ storage });
    const { id } = await engine.enqueue('sites.create', site('new'));
    const set = storage.set.bind(storage);
    const failing = vi
      .spyOn(storage, 'set')
      .mockImplementation((collection, key, value) =>
        collection === IDS
          ? Promise.reject(new Error('quota'))
          : set(collection, key, value),
      );
    connectivity.set('online');
    await expect(engine.sync()).rejects.toThrow('quota');
    expect(engine.queue.get(id)).toBeDefined();

    failing.mockRestore();
    await engine.sync();
    expect(createSite).toHaveBeenCalledTimes(2);
    expect(engine.queue.get(id)).toBeUndefined();
    expect(await storage.list(IDS)).toEqual([tmpRecord]);
  });

  it('requires a subject', () => {
    const { engine } = setup();
    expect(() =>
      engine.define({
        type: 'x',
        serverId: () => '1',
        execute: () => undefined,
      }),
    ).toThrow('declares serverId without a subject');
  });

  it('discards an expired write that no longer holds anyone', async () => {
    vi.useFakeTimers({ now: 1_000 });
    const storage = new MemoryStorage();
    await storage.set(IDS, 'site:tmp-1', tmpRecord);
    const { engine } = setup({ storage });
    engine.define({
      type: 'sites.note',
      subject: ({ id }: Site) => ({ entity: 'site', id }),
      expiry: { maxAgeMs: 100, action: 'discard' },
      execute: () => undefined,
    });
    const { id } = await engine.enqueue('sites.note', site('late'));
    await engine.enqueue('visits.create', visit('v'));
    await vi.advanceTimersByTimeAsync(200);
    expect(engine.queue.get(id)).toBeUndefined();
  });
});

describe('OfflineEngine edits that name a record with a server ID', () => {
  const known = async () => {
    const storage = new MemoryStorage();
    await storage.set(IDS, 'site:tmp-1', tmpRecord);
    return storage;
  };

  it('accepts one that would be a circular wait otherwise', async () => {
    const { engine } = setup({ storage: await known() });
    engine.define({
      type: 'sites.assign',
      subject: ({ id }: Assignment) => ({ entity: 'site', id }),
      dependsOn: ({ uid }: Assignment) => [{ entity: 'visit', id: uid }],
      execute: () => undefined,
    });
    const { id } = await engine.enqueue('visits.create', visit('v', '7'));
    await engine.enqueue('sites.assign', { id: 'tmp-1', uid: 'v' });
    await expect(engine.edit(id, visit('v'))).resolves.toBeDefined();
  });

  it('accepts one in FIFO with a write of the record behind it', async () => {
    const { engine } = setup({
      storage: await known(),
      sync: { mode: 'manual' },
    });
    const { id } = await engine.enqueue('visits.create', visit('v', '7'));
    await engine.enqueue('sites.rename', site('renamed'));
    await expect(engine.edit(id, visit('v'))).resolves.toBeDefined();
  });
});

describe('OfflineEngine server IDs by owner', () => {
  const owner = { onChange: 'keep' } as const;

  it('keeps them apart and clears only those of the owner', async () => {
    const { engine, storage, connectivity } = setup({ owner });
    connectivity.set('online');
    for (const name of ['a', 'b']) {
      await engine.setOwner(name);
      await engine.enqueue('sites.create', site(name));
      await engine.sync();
    }
    expect(await storage.list(`${IDS}:a`)).toEqual([tmpRecord]);
    expect(await storage.list(`${IDS}:b`)).toEqual([tmpRecord]);

    await engine.clearOwner('a');
    expect(await storage.list(`${IDS}:a`)).toEqual([]);
    expect(await storage.list(`${IDS}:b`)).toEqual([tmpRecord]);
  });

  it('does not use the IDs of another owner', async () => {
    const { engine, connectivity, state } = setup({ owner });
    await engine.setOwner('a');
    await engine.enqueue('sites.create', site('new'));
    connectivity.set('online');
    await engine.sync();
    connectivity.set('offline');

    const blocked = async () => {
      await engine.enqueue('sites.rename', site('renamed'));
      const { id } = await engine.enqueue('visits.create', visit('v'));
      return state(id);
    };
    await engine.setOwner('b');
    expect(await blocked()).toBe('waiting-for-dependency');
    await engine.setOwner('a');
    expect(await blocked()).toBe('offline');
    await engine.clearOwner('a');
    expect(await blocked()).toBe('waiting-for-dependency');
  });
});
