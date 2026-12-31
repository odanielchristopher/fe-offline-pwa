import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CommandDependencyError,
  MemoryStorage,
  OfflineEngine,
  type Command,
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

type Site = { id: string; name?: string };
type Visit = { uid: string; siteId: string };

const missing = { entity: 'site', id: 'tmp-1' };
const visit = (uid: string, siteId = 'tmp-1'): Visit => ({ uid, siteId });

function setup(
  options: Partial<OfflineEngineOptions> = {},
  { serverId = true, expiry = undefined as number | undefined } = {},
) {
  const storage = options.storage ?? new MemoryStorage();
  const connectivity = new FakeNetwork('offline');
  const engine = new OfflineEngine({
    storage,
    connectivity,
    sync: { mode: 'manual', order: 'lanes' },
    ...options,
  });
  engines.push(engine);
  const createSite = vi.fn(async (): Promise<unknown> => ({ id: '42' }));
  const subject = ({ id }: Site) => ({ entity: 'site', id });
  engine.define({
    type: 'sites.create',
    subject,
    ...(serverId
      ? { serverId: (response: unknown) => (response as Site).id }
      : {}),
    ...(expiry
      ? { expiry: { maxAgeMs: expiry, action: 'discard' as const } }
      : {}),
    execute: createSite,
  });
  engine.define({ type: 'sites.rename', subject, execute: () => undefined });
  engine.define({
    type: 'sites.audit',
    subject,
    lane: () => 'audit',
    execute: () => undefined,
  });
  engine.define({
    type: 'visits.create',
    subject: ({ uid }: Visit) => ({ entity: 'visit', id: uid }),
    dependsOn: ({ siteId }: Visit) => [{ entity: 'site', id: siteId }],
    execute: () => undefined,
  });
  const online = () => {
    connectivity.set('online');
    return engine.sync();
  };
  const get = (command: Command) => engine.queue.get(command.id);
  return { engine, storage, createSite, online, get };
}

const failure = {
  status: 'failed',
  lastError: { kind: 'dependency', missing },
};

describe('discarding the command that would bring a server ID', () => {
  it('fails the other commands of the record and its dependents only', async () => {
    const { engine, get } = setup();
    const create = await engine.enqueue('sites.create', { id: 'tmp-1' });
    const rename = await engine.enqueue('sites.rename', { id: 'tmp-1' });
    const waiting = await engine.enqueue('visits.create', visit('v'));
    const other = await engine.enqueue('visits.create', visit('w', '7'));
    const events: string[] = [];
    engine.subscribe((event) => {
      if ('command' in event) events.push(`${event.type}:${event.command.id}`);
    });

    await engine.discard(create.id);
    expect(get(create)).toBeUndefined();
    expect(get(rename)).toMatchObject(failure);
    expect(get(waiting)).toMatchObject(failure);
    expect(get(other)).toEqual(other);
    // The failures come first: an interruption releases nobody.
    expect(events).toEqual([
      `failed:${rename.id}`,
      `failed:${waiting.id}`,
      `discarded:${create.id}`,
    ]);
  });

  it('rejects whoever waits for the result', async () => {
    const { engine } = setup();
    const create = await engine.enqueue('sites.create', { id: 'tmp-1' });
    const result = engine.send('visits.create', visit('v'));
    const rejection = expect(result).rejects.toMatchObject({
      name: 'CommandDependencyError',
      missing,
    });
    await vi.waitFor(() => expect(engine.queue.list()).toHaveLength(2));
    await engine.discard(create.id);
    await rejection;
    await expect(result).rejects.toBeInstanceOf(CommandDependencyError);
  });

  it('fails the dependents of a discarded subject', async () => {
    const { engine, get } = setup();
    await engine.enqueue('sites.create', { id: 'tmp-1' });
    await engine.enqueue('sites.rename', { id: 'tmp-1' });
    const waiting = await engine.enqueue('visits.create', visit('v'));
    await engine.discardSubject(missing);
    expect(engine.queue.list()).toEqual([get(waiting)]);
    expect(get(waiting)).toMatchObject(failure);
  });

  it('leaves alone what was written before it', async () => {
    const { engine, get } = setup();
    const before = await engine.enqueue('visits.create', visit('v', '7'));
    const save = await engine.enqueue('sites.create', { id: '7' });
    await engine.discard(save.id);
    expect(get(before)).toEqual(before);
  });

  it('fails nothing while another command can bring the ID', async () => {
    const { engine, get } = setup();
    const first = await engine.enqueue('sites.create', { id: 'tmp-1' });
    await engine.enqueue('sites.create', { id: 'tmp-1' });
    const waiting = await engine.enqueue('visits.create', visit('v'));
    await engine.discard(first.id);
    expect(get(waiting)).toEqual(waiting);
  });

  it('fails nothing when the ID is already known', async () => {
    const storage = new MemoryStorage();
    await storage.set('server-ids', 'site:tmp-1', {
      entity: 'site',
      localId: 'tmp-1',
      serverId: '42',
    });
    const { engine, get } = setup({ storage });
    const save = await engine.enqueue('sites.create', { id: 'tmp-1' });
    const waiting = await engine.enqueue('visits.create', visit('v'));
    await engine.discard(save.id);
    expect(get(waiting)).toEqual(waiting);
  });

  it('fails nothing without serverId', async () => {
    const { engine, get } = setup({}, { serverId: false });
    const create = await engine.enqueue('sites.create', { id: 'tmp-1' });
    const waiting = await engine.enqueue('visits.create', visit('v'));
    await engine.discard(create.id);
    expect(get(waiting)).toEqual(waiting);
  });
});

describe('other ways a server ID is lost', () => {
  it('fails the dependents when the policy removes the refused creation', async () => {
    const { engine, createSite, online, get } = setup({
      onTerminalFailure: () => 'remove',
    });
    createSite.mockRejectedValueOnce(new Error('refused'));
    await engine.enqueue('sites.create', { id: 'tmp-1' });
    const waiting = await engine.enqueue('visits.create', visit('v'));
    await online();
    expect(engine.queue.list()).toHaveLength(1);
    expect(get(waiting)).toMatchObject(failure);
  });

  it('keeps them waiting while the refused creation stays', async () => {
    const { engine, createSite, online, get } = setup();
    createSite.mockRejectedValueOnce(new Error('refused'));
    await engine.enqueue('sites.create', { id: 'tmp-1' });
    const waiting = await engine.enqueue('visits.create', visit('v'));
    await online();
    expect(get(waiting)).toEqual(waiting);
  });

  it.each([undefined, { id: 42 }])(
    'fails them when the response %j has no ID',
    async (response) => {
      const { engine, createSite, online, get } = setup();
      createSite.mockResolvedValueOnce(response);
      const create = await engine.enqueue('sites.create', { id: 'tmp-1' });
      const waiting = await engine.enqueue('visits.create', visit('v'));
      expect((await online()).completed).toEqual([create.id]);
      expect(get(waiting)).toMatchObject(failure);
    },
  );

  it('fails what an expired creation leaves in a declared lane', async () => {
    vi.useFakeTimers({ now: 1_000 });
    const { engine, get } = setup({}, { expiry: 100 });
    const create = await engine.enqueue('sites.create', { id: 'tmp-1' });
    const audit = await engine.enqueue('sites.audit', { id: 'tmp-1' });
    await vi.advanceTimersByTimeAsync(200);
    expect(get(create)).toBeUndefined();
    expect(get(audit)).toMatchObject(failure);
  });
});

describe('a command that failed for a missing server ID', () => {
  async function failed(options: Partial<OfflineEngineOptions> = {}) {
    const context = setup(options);
    const { engine } = context;
    const create = await engine.enqueue('sites.create', { id: 'tmp-1' });
    const rename = await engine.enqueue('sites.rename', { id: 'tmp-1' });
    const waiting = await engine.enqueue('visits.create', visit('v'));
    await engine.discard(create.id);
    return { ...context, rename, waiting };
  }

  it('is not retried, also after a reload', async () => {
    const storage = new MemoryStorage();
    const first = await failed({ storage });
    first.engine.dispose();
    const { engine } = setup({ storage });
    await engine.restore();
    expect(engine.canRetry(first.waiting.id)).toBe(false);
    await expect(engine.retry(first.waiting.id)).rejects.toThrow(
      'refers to site "tmp-1", whose server ID will not arrive',
    );
  });

  it('accepts an edit that names another record, and is sent', async () => {
    const { engine, online, waiting, get } = await failed();
    await expect(engine.edit(waiting.id, visit('v'))).rejects.toThrow(
      'Choose another site or discard it',
    );
    expect(get(waiting)).toMatchObject(failure);

    const edited = await engine.edit(waiting.id, visit('v', '7'));
    expect(edited.status).toBe('pending');
    expect(edited.lastError).toBeUndefined();
    expect((await online()).completed).toContain(waiting.id);
  });

  it('cannot be edited when the record is its own subject', async () => {
    const { engine, rename } = await failed();
    await expect(
      engine.edit(rename.id, { id: 'tmp-1', name: 'b' }),
    ).rejects.toThrow('can only be discarded');
  });

  it('is retried once another creation brought the ID', async () => {
    const { engine, online, rename, waiting } = await failed();
    await engine.discard(rename.id);
    await engine.enqueue('sites.create', { id: 'tmp-1' });
    expect(engine.canRetry(waiting.id)).toBe(false);
    await online();
    expect(engine.canRetry(waiting.id)).toBe(true);
    await engine.retry(waiting.id);
    expect((await engine.sync()).completed).toEqual([waiting.id]);
  });
});
