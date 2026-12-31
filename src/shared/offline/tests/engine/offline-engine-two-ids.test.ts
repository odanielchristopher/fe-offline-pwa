import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  MemoryStorage,
  OfflineEngine,
  type OfflineEngineOptions,
} from '../../index';
import { FakeNetwork } from '../connectivity/fake-network';

const engines: OfflineEngine[] = [];
afterEach(() => {
  engines.splice(0).forEach((engine) => engine.dispose());
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type Site = { id: string; name: string };
type Visit = { uid: string; siteId: string };

const tmpSubject = { entity: 'site', id: 'tmp-1' };
const site = (name: string, id: string): Site => ({ id, name });

/** An engine that already knows that site `tmp-1` is `42` in the server. */
async function setup(options: Partial<OfflineEngineOptions> = {}) {
  const storage = new MemoryStorage();
  await storage.set('server-ids', 'site:tmp-1', {
    entity: 'site',
    localId: 'tmp-1',
    serverId: '42',
  });
  const connectivity = new FakeNetwork('offline');
  const engine = new OfflineEngine({
    storage,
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
  engine.define({
    type: 'visits.create',
    subject: ({ uid }: Visit) => ({ entity: 'visit', id: uid }),
    dependsOn: ({ siteId }: Visit) => [{ entity: 'site', id: siteId }],
    execute: async ({ uid }: Visit) => void sent.push(uid),
  });
  await engine.restore();
  return { engine, storage, connectivity, sent, saveSite };
}

describe('a record with a temporary ID and a server ID', () => {
  it('has one lane, so an older edit never overwrites a newer one', async () => {
    const { engine, connectivity, sent, saveSite } = await setup();
    const older = await engine.enqueue('sites.save', site('older', 'tmp-1'));
    const newer = await engine.enqueue('sites.save', site('newer', '42'));
    expect(newer).toMatchObject({
      subject: tmpSubject,
      lane: older.lane,
      payload: site('newer', '42'),
    });

    saveSite.mockRejectedValueOnce(new Error('refused'));
    connectivity.set('online');
    await engine.sync();
    expect(sent).toEqual([]);
    await engine.retry(older.id);
    await engine.sync();
    expect(sent).toEqual(['older', 'newer']);
  });

  it('is found and discarded by either ID', async () => {
    const { engine } = await setup();
    const first = await engine.enqueue('sites.save', site('a', 'tmp-1'));
    const second = await engine.enqueue('sites.save', site('b', '42'));
    const other = await engine.enqueue('sites.save', site('c', '7'));
    const ids = (id: string) =>
      engine.commandsOf({ entity: 'site', id }).map((command) => command.id);
    expect(ids('tmp-1')).toEqual([first.id, second.id]);
    expect(ids('42')).toEqual([first.id, second.id]);
    expect(engine.commandsOf({ entity: 'visit', id: '42' })).toEqual([]);

    const { discarded } = await engine.discardSubject({
      entity: 'site',
      id: '42',
    });
    expect(discarded).toEqual([first.id, second.id]);
    expect(engine.queue.list()).toEqual([other]);
  });

  it('is one dependency, and never a dependency on itself', async () => {
    const { engine } = await setup();
    engine.define({
      type: 'sites.link',
      subject: ({ id }: { id: string }) => ({ entity: 'site', id }),
      dependsOn: () => [
        { entity: 'site', id: '42' },
        { entity: 'site', id: '7' },
      ],
      execute: () => undefined,
    });
    const link = await engine.enqueue('sites.link', { id: 'tmp-1' });
    expect(link.dependsOn?.map(({ id }) => id)).toEqual(['7']);
    const visit = await engine.enqueue('visits.create', {
      uid: 'v',
      siteId: '42',
    });
    expect(visit.dependsOn?.map(({ id }) => id)).toEqual(['tmp-1']);
  });

  it('accepts an edit whose payload changes from one ID to the other', async () => {
    const { engine } = await setup();
    const { id } = await engine.enqueue('sites.save', site('a', 'tmp-1'));
    const edited = await engine.edit(id, site('b', '42'));
    expect(edited).toMatchObject({
      subject: tmpSubject,
      payload: site('b', '42'),
    });
  });

  it('compacts writes made with either ID', async () => {
    const { engine } = await setup();
    engine.define({
      type: 'sites.rename',
      subject: ({ id }: Site) => ({ entity: 'site', id }),
      compact: 'latest',
      execute: () => undefined,
    });
    const first = await engine.enqueue('sites.rename', site('a', 'tmp-1'));
    const second = await engine.enqueue('sites.rename', site('b', '42'));
    expect(second.id).toBe(first.id);
    expect(engine.queue.list()).toHaveLength(1);
  });

  it('keeps a lane declared by the application', async () => {
    const { engine } = await setup();
    engine.define({
      type: 'sites.audit',
      subject: ({ id }: Site) => ({ entity: 'site', id }),
      lane: ({ id }: Site) => `audit-${id}`,
      execute: () => undefined,
    });
    const command = await engine.enqueue('sites.audit', site('a', '42'));
    expect(command).toMatchObject({ subject: tmpSubject, lane: 'audit-42' });
  });

  it('does not ask to convert a payload that has the server ID', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { engine, connectivity } = await setup();
    await engine.enqueue('visits.create', { uid: 'v', siteId: '42' });
    connectivity.set('online');
    await engine.sync();
    expect(warn).not.toHaveBeenCalled();

    await engine.enqueue('visits.create', { uid: 'w', siteId: 'tmp-1' });
    await engine.sync();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('is not pending in a handler that converts the server ID', async () => {
    const { engine, connectivity } = await setup();
    const resolved: string[] = [];
    engine.define({
      type: 'sites.sync',
      subject: ({ id }: Site) => ({ entity: 'site', id }),
      serverId: () => '42',
      execute: () => Promise.reject(new Error('refused')),
    });
    engine.define({
      type: 'notes.add',
      subject: () => ({ entity: 'note', id: 'n' }),
      execute: (_: null, { resolveId }) =>
        void resolved.push(resolveId('site', '42')),
    });
    await engine.enqueue('sites.sync', site('a', '42'));
    await engine.enqueue('notes.add', null);
    connectivity.set('online');
    await engine.sync();
    expect(resolved).toEqual(['42']);
  });
});

describe('a command queued with the server ID before it was known', () => {
  /** The first answer to the creation is lost; the second one arrives. */
  function lostResponse(storage = new MemoryStorage()) {
    const connectivity = new FakeNetwork('offline');
    const engine = new OfflineEngine({
      storage,
      connectivity,
      sync: { mode: 'manual', order: 'lanes' },
    });
    engines.push(engine);
    const sent: string[] = [];
    const rename = vi.fn(async ({ name }: Site) => void sent.push(name));
    engine.define({
      type: 'sites.create',
      subject: ({ id }: Site) => ({ entity: 'site', id }),
      serverId: () => '42',
      execute: () => undefined,
    });
    engine.define({
      type: 'sites.rename',
      subject: ({ id }: Site) => ({ entity: 'site', id }),
      execute: rename,
    });
    engine.define({
      type: 'sites.audit',
      subject: ({ id }: Site) => ({ entity: 'site', id }),
      lane: () => 'audit',
      execute: () => Promise.reject(new Error('refused')),
    });
    return { engine, storage, connectivity, sent, rename };
  }

  it('goes before what is written later, even after failing', async () => {
    const { engine, connectivity, sent, rename } = lostResponse();
    await engine.enqueue('sites.create', site('new', 'tmp-1'));
    const old = await engine.enqueue('sites.rename', site('old', '42'));
    expect(old.lane).toBe('site:42');
    rename.mockRejectedValueOnce(new Error('refused'));
    connectivity.set('online');
    await engine.sync();
    expect(engine.queue.get(old.id)).toMatchObject({
      subject: tmpSubject,
      lane: 'site:tmp-1',
      sequence: old.sequence,
      payload: site('old', '42'),
    });

    await engine.enqueue('sites.rename', site('fresh', '42'));
    await engine.sync();
    expect(sent).toEqual([]);
    await engine.retry(old.id);
    await engine.sync();
    expect(sent).toEqual(['old', 'fresh']);
  });

  it('keeps a lane declared by the application', async () => {
    const { engine, connectivity } = lostResponse();
    await engine.enqueue('sites.create', site('new', 'tmp-1'));
    const { id } = await engine.enqueue('sites.audit', site('a', '42'));
    connectivity.set('online');
    await engine.sync();
    expect(engine.queue.get(id)).toMatchObject({
      subject: tmpSubject,
      lane: 'audit',
    });
  });

  it('is adjusted at restoration when the page closed before', async () => {
    const storage = new MemoryStorage();
    const before = lostResponse(storage);
    const { id } = await before.engine.enqueue('sites.rename', site('a', '42'));
    before.engine.dispose();
    await storage.set('server-ids', 'site:tmp-1', {
      entity: 'site',
      localId: 'tmp-1',
      serverId: '42',
    });

    const { engine } = lostResponse(storage);
    await engine.restore();
    expect(engine.queue.get(id)).toMatchObject({ lane: 'site:tmp-1' });
    expect(await storage.get('commands', id)).toMatchObject({
      lane: 'site:tmp-1',
    });
  });
});
