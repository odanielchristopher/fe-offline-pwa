import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  MemoryStorage,
  OfflineEngine,
  type Command,
  type EngineEvent,
  type OfflineEngineOptions,
} from '../../index';
import { FakeNetwork } from '../connectivity/fake-network';

const engines: OfflineEngine[] = [];
afterEach(() => {
  engines.splice(0).forEach((engine) => engine.dispose());
  vi.useRealTimers();
});

type Visit = { uid: string; site: string };
const subject = ({ uid }: Visit) => ({ entity: 'visit', id: uid });
const visit = (site: string, uid = '42'): Visit => ({ uid, site });

/** An offline engine with the type `visits.create` declared. */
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
  const execute = vi.fn(async (payload: Visit) => payload.site);
  engine.define({ type: 'visits.create', subject, execute });
  return { engine, storage, connectivity, events, execute };
}

function stored(fields: Partial<Command> = {}): Command {
  return {
    id: 'a',
    type: 'visits.create',
    payload: visit('1'),
    status: 'pending',
    attempts: 0,
    createdAt: Date.now(),
    sequence: 1,
    ...fields,
  };
}

async function seed(command: Command) {
  const storage = new MemoryStorage();
  await storage.set('commands', command.id, command);
  return storage;
}

describe('OfflineEngine.edit', () => {
  it('replaces the payload in place and sends only the final content', async () => {
    const { engine, storage, connectivity, events, execute } = setup();
    const first = await engine.enqueue('visits.create', visit('1'));
    await engine.enqueue('visits.create', visit('2'));

    const edited = await engine.edit(first.id, visit('9'));
    expect(edited).toEqual({
      ...first,
      payload: visit('9'),
      createdAt: edited.createdAt,
    });
    expect(await storage.get('commands', first.id)).toEqual(edited);
    expect(events).toEqual([{ type: 'edited', command: edited }]);

    connectivity.set('online');
    await engine.sync();
    expect(execute.mock.calls.map(([payload]) => payload.site)).toEqual([
      '9',
      '2',
    ]);
  });

  it('keeps the caller of send waiting for the edited command', async () => {
    const { engine, connectivity } = setup();
    const result = engine.send('visits.create', visit('1'));
    await vi.waitFor(() => expect(engine.queue.list()).toHaveLength(1));
    await engine.edit(engine.queue.list()[0]!.id, visit('9'));
    connectivity.set('online');
    await engine.sync();
    await expect(result).resolves.toBe('9');
  });

  it('stores the payload as it was when the edit was requested', async () => {
    const { engine } = setup();
    const { id } = await engine.enqueue('visits.create', visit('1'));
    const payload = visit('9');
    const editing = engine.edit(id, payload);
    payload.site = 'changed later';
    expect((await editing).payload.site).toBe('9');
  });

  it('counts the validity from the edit', async () => {
    vi.useFakeTimers({ now: 0 });
    const { engine } = setup({ expiry: { maxAgeMs: 1_000, action: 'fail' } });
    const { id } = await engine.enqueue('visits.create', visit('1'));
    await vi.advanceTimersByTimeAsync(900);
    await engine.edit(id, visit('9'));
    await vi.advanceTimersByTimeAsync(900);
    expect(engine.queue.get(id)?.status).toBe('pending');
    await vi.advanceTimersByTimeAsync(100);
    expect(engine.queue.get(id)?.lastError?.kind).toBe('expired');
    await expect(engine.edit(id, visit('10'))).rejects.toThrow(
      'can only be discarded',
    );
  });

  it('fixes a stored command whose subject could not be derived', async () => {
    const { engine, connectivity, execute } = setup({
      storage: await seed(stored({ payload: null })),
    });
    await engine.restore();
    expect(engine.queue.get('a')?.status).toBe('failed');

    const edited = await engine.edit('a', visit('9'));
    expect(edited).toMatchObject({
      status: 'pending',
      subject: { entity: 'visit', id: '42' },
      lane: 'visit:42',
    });
    expect(edited).not.toHaveProperty('lastError');
    connectivity.set('online');
    await engine.sync();
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('keeps a stored lane that the type no longer declares', async () => {
    const { engine } = setup({
      storage: await seed(stored({ lane: 'old-lane' })),
    });
    await engine.restore();
    expect((await engine.edit('a', visit('9'))).lane).toBe('old-lane');
  });

  it('sends the edited command by itself in automatic mode', async () => {
    const { engine, connectivity, execute } = setup({
      sync: { mode: 'automatic' },
      storage: await seed(stored({ payload: null })),
    });
    connectivity.set('online');
    await engine.restore();
    await engine.edit('a', visit('9'));
    await vi.waitFor(() => expect(engine.queue.list()).toEqual([]));
    expect(execute).toHaveBeenCalledTimes(1);
  });
});

describe('OfflineEngine.edit refusals', () => {
  /** Expects the edit to reject and to leave the stored command as it was. */
  async function expectRefusal(
    { engine, storage }: ReturnType<typeof setup>,
    payload: unknown,
    message: string,
  ) {
    await engine.restore();
    const before = await storage.get('commands', 'a');
    await expect(engine.edit('a', payload)).rejects.toThrow(message);
    expect(await storage.get('commands', 'a')).toEqual(before);
  }

  it('refuses another subject', async () => {
    await expectRefusal(
      setup({ storage: await seed(stored()) }),
      visit('1', '77'),
      'cannot move to another subject or lane',
    );
  });

  it('refuses another lane of the same subject', async () => {
    const mounted = setup({
      storage: await seed(stored({ type: 'visits.bySite' })),
    });
    mounted.engine.define({
      type: 'visits.bySite',
      subject,
      lane: ({ site }: Visit) => site,
      execute: vi.fn(),
    });
    await expectRefusal(mounted, visit('2'), 'cannot move to another');
  });

  it('refuses a command that left the queue', async () => {
    await expectRefusal(setup(), visit('9'), 'is no longer in the queue');
  });

  it('refuses a type that is not declared', async () => {
    await expectRefusal(
      setup({ storage: await seed(stored({ type: 'other' })) }),
      visit('9'),
      'is not in the format declared',
    );
  });

  it('refuses a payload newer than the declared version', async () => {
    await expectRefusal(
      setup({ storage: await seed(stored({ version: 2 })) }),
      visit('9'),
      'is not in the format declared',
    );
  });

  it('refuses a retired type', async () => {
    await expectRefusal(
      setup({
        storage: await seed(stored({ type: 'visits.old' })),
        retiredTypes: { 'visits.old': 'fail' },
      }),
      visit('9'),
      'can only be discarded',
    );
  });

  it('refuses a payload that is not JSON', async () => {
    const mounted = setup({ storage: await seed(stored()) });
    await mounted.engine.restore();
    await expect(mounted.engine.edit('a', { count: 1n })).rejects.toThrow();
    expect(mounted.engine.queue.get('a')?.payload).toEqual(visit('1'));
  });

  it('refuses a command that is being sent', async () => {
    const { engine, connectivity, execute } = setup();
    let finish!: (site: string) => void;
    execute.mockImplementation(
      () => new Promise<string>((resolve) => (finish = resolve)),
    );
    const { id } = await engine.enqueue('visits.create', visit('1'));
    connectivity.set('online');
    const syncing = engine.sync();
    await vi.waitFor(() => expect(execute).toHaveBeenCalled());
    await expect(engine.edit(id, visit('9'))).rejects.toThrow(
      'already sending',
    );
    finish('1');
    await syncing;
    expect(engine.queue.list()).toEqual([]);
  });
});
