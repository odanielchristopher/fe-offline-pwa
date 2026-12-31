import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BatchSyncTransport,
  MemoryStorage,
  OfflineEngine,
  type OfflineEngineOptions,
  type ResolveId,
} from '../../index';
import { FakeNetwork } from '../connectivity/fake-network';

const engines: OfflineEngine[] = [];
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'development');
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  engines.splice(0).forEach((engine) => engine.dispose());
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type Site = { id: string };
type Visit = { uid: string; siteId: string };

/** The server answers 42 for any site. `declared` visits depend on theirs. */
function setup(
  options: Partial<OfflineEngineOptions> = {},
  { declared = true, converts = true } = {},
) {
  const connectivity = new FakeNetwork('offline');
  const engine = new OfflineEngine({
    storage: new MemoryStorage(),
    connectivity,
    sync: { mode: 'manual', order: 'lanes' },
    ...options,
  });
  engines.push(engine);
  const createSite = vi.fn(async (): Promise<unknown> => ({ id: '42' }));
  engine.define({
    type: 'sites.create',
    subject: ({ id }: Site) => ({ entity: 'site', id }),
    serverId: (response) => (response as Site).id,
    execute: createSite,
  });
  const received: string[] = [];
  engine.define({
    type: 'visits.create',
    subject: ({ uid }: Visit) => ({ entity: 'visit', id: uid }),
    ...(declared
      ? { dependsOn: ({ siteId }: Visit) => [{ entity: 'site', id: siteId }] }
      : {}),
    execute: async ({ siteId }: Visit, { resolveId }) =>
      void received.push(converts ? resolveId('site', siteId) : siteId),
  });
  const online = () => {
    connectivity.set('online');
    return engine.sync();
  };
  return { engine, createSite, received, online };
}

const visit = (uid: string, siteId = 'tmp-1'): Visit => ({ uid, siteId });

describe('resolveId in a handler', () => {
  it('converts a temporary ID and keeps the payload as written', async () => {
    const { engine, received, online } = setup();
    await engine.enqueue('sites.create', { id: 'tmp-1' });
    await engine.enqueue('visits.create', visit('v'));
    const completed: unknown[] = [];
    engine.on('completed', ({ command }) => completed.push(command.payload));
    await online();
    expect(received).toEqual(['42']);
    expect(completed).toContainEqual(visit('v'));
    expect(warn).not.toHaveBeenCalled();
  });

  it('returns an ID the engine does not know', async () => {
    const { engine, received, online } = setup();
    await engine.enqueue('visits.create', visit('v', '7'));
    await online();
    expect(received).toEqual(['7']);
  });

  it.each(['tmp-1', '42'])(
    'explains both cases when %s has a queued write and was not declared',
    async (siteId) => {
      const { engine, createSite, received, online } = setup(
        {},
        { declared: false },
      );
      createSite.mockRejectedValueOnce(new Error('refused'));
      const source = await engine.enqueue('sites.create', { id: siteId });
      const { id } = await engine.enqueue('visits.create', visit('v', siteId));
      await online();
      expect(received).toEqual([]);
      const { message } = engine.queue.get(id)!.lastError!;
      expect(message).toContain(
        `"visits.create" cannot resolve site "${siteId}"`,
      );
      expect(message).toContain(`"${source.id}" of type "sites.create"`);
      expect(message).toContain('dependsOn of "visits.create"');
      expect(message).toContain(`"${siteId}" is a temporary ID`);
      expect(message).toContain(`"${siteId}" is already the server ID`);
    },
  );

  it('goes after the queued write once a server ID is declared', async () => {
    const { engine, createSite, received, online } = setup();
    createSite.mockRejectedValueOnce(new Error('refused'));
    const source = await engine.enqueue('sites.create', { id: '42' });
    await engine.enqueue('visits.create', visit('v', '42'));
    await online();
    expect(received).toEqual([]);
    await engine.retry(source.id);
    await engine.sync();
    expect(received).toEqual(['42']);
  });

  it('is not stopped by a write made after a declared dependency', async () => {
    const { engine, createSite, received, online } = setup();
    createSite.mockRejectedValue(new Error('refused'));
    await engine.enqueue('visits.create', visit('v', '7'));
    await engine.enqueue('sites.create', { id: '7' });
    await online();
    expect(received).toEqual(['7']);
  });

  it('is not stopped in FIFO by a write behind it', async () => {
    const { engine, received, online } = setup(
      { sync: { mode: 'manual' } },
      { declared: false },
    );
    await engine.enqueue('visits.create', visit('v', '7'));
    await engine.enqueue('sites.create', { id: '7' });
    await online();
    expect(received).toEqual(['7']);
  });

  it('lets a command ask for its own subject', async () => {
    const { engine, online } = setup();
    const resolved: string[] = [];
    engine.define({
      type: 'sites.save',
      subject: ({ id }: Site) => ({ entity: 'site', id }),
      serverId: () => '43',
      execute: ({ id }: Site, { resolveId }) =>
        void resolved.push(resolveId('site', id)),
    });
    await engine.enqueue('sites.save', { id: 'tmp-2' });
    await engine.enqueue('sites.save', { id: 'tmp-2' });
    await online();
    expect(resolved).toEqual(['tmp-2', '43']);
  });

  it('warns when the handler sends the temporary ID', async () => {
    const { engine, received, online } = setup({}, { converts: false });
    await engine.enqueue('sites.create', { id: 'tmp-1' });
    await engine.enqueue('visits.create', visit('v'));
    await online();
    expect(received).toEqual(['tmp-1']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        '"visits.create" was sent without converting site "tmp-1", whose server ID is "42"',
      ),
    );
  });
});

describe('resolveId in a batch', () => {
  it('comes with each command and stays out of its JSON', async () => {
    const bodies: string[] = [];
    const resolved: string[] = [];
    const { engine, online } = setup({
      sync: {
        mode: 'manual',
        order: 'lanes',
        transport: new BatchSyncTransport(async (commands) => {
          bodies.push(JSON.stringify(commands));
          return commands.map(({ id, type, payload, resolveId }) => {
            if (type === 'visits.create') {
              resolved.push(resolveId('site', (payload as Visit).siteId));
            }
            return { id, status: 'success' as const, result: { id: '42' } };
          });
        }),
      },
    });
    await engine.enqueue('sites.create', { id: 'tmp-1' });
    await engine.enqueue('visits.create', visit('v'));
    await online();
    expect(resolved).toEqual(['42']);
    expect(bodies.join()).not.toContain('resolveId');
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('engine.resolveId', () => {
  it('returns the same ID until the server answers, without throwing', async () => {
    const { engine, online } = setup();
    await engine.enqueue('sites.create', { id: 'tmp-1' });
    expect(engine.resolveId('site', 'tmp-1')).toBe('tmp-1');
    await online();
    expect(engine.resolveId('site', 'tmp-1')).toBe('42');
    expect(engine.resolveId('site', '42')).toBe('42');
    expect(engine.resolveId('visit', 'tmp-1')).toBe('tmp-1');
  });

  it('answers after a reload, for the current owner only', async () => {
    const storage = new MemoryStorage();
    const owner = { onChange: 'keep' } as const;
    const first = setup({ storage, owner });
    await first.engine.setOwner('a');
    await first.engine.enqueue('sites.create', { id: 'tmp-1' });
    await first.online();
    first.engine.dispose();

    const { engine } = setup({ storage, owner });
    const resolve: ResolveId = (entity, id) => engine.resolveId(entity, id);
    await engine.restore();
    expect(resolve('site', 'tmp-1')).toBe('tmp-1');
    await engine.setOwner('a');
    expect(resolve('site', 'tmp-1')).toBe('42');
    await engine.setOwner('b');
    expect(resolve('site', 'tmp-1')).toBe('tmp-1');
  });
});
