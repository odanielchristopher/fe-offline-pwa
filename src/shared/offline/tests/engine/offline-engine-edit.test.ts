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
  });

  it('recovers an expired command and the lane it was holding', async () => {
    vi.useFakeTimers({ now: 0 });
    const { engine, connectivity, execute } = setup({
      expiry: { maxAgeMs: 1_000, action: 'fail' },
    });
    const { id } = await engine.enqueue('visits.create', visit('1'));
    await vi.advanceTimersByTimeAsync(500);
    await engine.enqueue('visits.create', visit('2'));
    await vi.advanceTimersByTimeAsync(500);
    expect(engine.queue.get(id)?.lastError?.kind).toBe('expired');
    await expect(engine.retry(id)).rejects.toThrow(
      'has expired and can only be edited or discarded',
    );

    const edited = await engine.edit(id, visit('9'));
    expect(edited).toMatchObject({ id, status: 'pending', createdAt: 1_000 });
    expect(edited).not.toHaveProperty('lastError');
    connectivity.set('online');
    await engine.sync();
    expect(execute.mock.calls.map(([payload]) => payload.site)).toEqual([
      '9',
      '2',
    ]);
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

describe('OfflineEngine.edit after an attempt', () => {
  /** Sends a visit that fails with `error` and returns its queued command. */
  async function sendOnce(
    { engine, connectivity, execute }: ReturnType<typeof setup>,
    error: Error,
  ) {
    execute.mockRejectedValueOnce(error);
    await engine.enqueue('visits.create', visit('1'));
    connectivity.set('online');
    await engine.sync();
    return engine.queue.list()[0]!;
  }
  const refused = () => new Error('invalid');
  /** Classifies every error as one worth retrying, so the command backs off. */
  const transient = { classifyError: () => 'transient' as const };

  it('gives the edited command a new ID in the same position', async () => {
    const mounted = setup();
    const { engine, storage, events, execute } = mounted;
    const sent = await sendOnce(mounted, refused());
    expect(sent).toMatchObject({ status: 'failed', attempts: 1 });
    await engine.enqueue('visits.create', visit('2'));

    const edited = await engine.edit(sent.id, visit('9'));
    expect(edited.id).not.toBe(sent.id);
    expect(edited).toEqual({
      id: edited.id,
      type: sent.type,
      payload: visit('9'),
      status: 'pending',
      attempts: 0,
      createdAt: edited.createdAt,
      sequence: sent.sequence,
      version: 1,
      subject: sent.subject,
      lane: sent.lane,
      supersedes: sent.id,
    });
    expect(engine.queue.list()[0]).toEqual(edited);
    expect(await storage.get('commands', sent.id)).toBeUndefined();
    expect(await storage.get('commands', edited.id)).toEqual(edited);
    expect(events.at(-1)).toEqual({
      type: 'edited',
      command: edited,
      previousId: sent.id,
    });

    execute.mockClear();
    await engine.sync();
    expect(execute.mock.calls[0]).toEqual([
      visit('9'),
      expect.objectContaining({ commandId: edited.id }),
    ]);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(await storage.list('commands')).toEqual([]);
  });

  it('recovers a failure that outlived its validity', async () => {
    vi.useFakeTimers({ now: 0 });
    const mounted = setup({ expiry: { maxAgeMs: 1_000, action: 'fail' } });
    const { engine } = mounted;
    const sent = await sendOnce(mounted, refused());
    vi.setSystemTime(2_000);
    expect(engine.canRetry(sent.id)).toBe(false);

    const edited = await engine.edit(sent.id, visit('9'));
    expect(edited).toMatchObject({
      status: 'pending',
      attempts: 0,
      createdAt: 2_000,
      supersedes: sent.id,
    });
    await engine.sync();
    expect(engine.queue.list()).toEqual([]);
  });

  it('sends without waiting for the backoff of the previous content', async () => {
    const mounted = setup(transient);
    const { engine, execute } = mounted;
    const sent = await sendOnce(mounted, new Error('unavailable'));
    expect(sent.nextAttemptAt).toBeGreaterThan(Date.now());

    await engine.edit(sent.id, visit('9'));
    await engine.sync();
    expect(execute).toHaveBeenLastCalledWith(visit('9'), expect.anything());
    expect(engine.queue.list()).toEqual([]);
  });

  it('keeps the caller of send waiting for the new ID', async () => {
    const { engine, connectivity, execute } = setup(transient);
    execute.mockRejectedValueOnce(new Error('unavailable'));
    connectivity.set('online');
    const result = engine.send('visits.create', visit('1'));
    await vi.waitFor(() =>
      expect(engine.queue.list()[0]?.nextAttemptAt).toBeDefined(),
    );
    await engine.edit(engine.queue.list()[0]!.id, visit('9'));
    await engine.sync();
    await expect(result).resolves.toBe('9');
  });

  it('keeps the new ID while that content was not sent', async () => {
    const mounted = setup();
    const { engine } = mounted;
    const sent = await sendOnce(mounted, refused());
    const first = await engine.edit(sent.id, visit('8'));
    const second = await engine.edit(first.id, visit('9'));
    expect(second).toMatchObject({ id: first.id, supersedes: sent.id });
  });

  it('keeps a subject that came from the first ID', async () => {
    const mounted = setup();
    const { engine, connectivity } = mounted;
    engine.define({
      type: 'visits.draft',
      subject: (_: Visit, { commandId }) => ({
        entity: 'visit',
        id: commandId,
      }),
      execute: vi.fn().mockRejectedValue(refused()),
    });
    const sent = await engine.enqueue('visits.draft', visit('1'));
    connectivity.set('online');
    await engine.sync();
    const first = await engine.edit(sent.id, visit('8'));
    await engine.sync();
    const second = await engine.edit(first.id, visit('9'));
    expect(new Set([sent.id, first.id, second.id]).size).toBe(3);
    expect(second.subject).toEqual({ entity: 'visit', id: sent.id });
    expect(second.lane).toBe(sent.lane);
  });

  it('finishes on restoration an edit interrupted between the writes', async () => {
    const storage = await seed(stored({ attempts: 1 }));
    const next = stored({ id: 'b', payload: visit('9'), supersedes: 'a' });
    await storage.set('commands', 'b', next);
    const { engine, connectivity, execute } = setup({ storage });

    await engine.restore();
    expect(engine.queue.list().map(({ id }) => id)).toEqual(['b']);
    expect(await storage.get('commands', 'a')).toBeUndefined();
    connectivity.set('online');
    await engine.sync();
    expect(execute.mock.calls.map(([payload]) => payload.site)).toEqual(['9']);
  });

  it('never brings back the previous content when its deletion failed', async () => {
    const storage = await seed(stored({ attempts: 1 }));
    const { engine, connectivity, execute } = setup({ storage });
    await engine.restore();
    vi.spyOn(storage, 'delete').mockRejectedValueOnce(new Error('disk'));
    const edited = await engine.edit('a', visit('9'));
    expect(engine.queue.list()).toEqual([edited]);
    expect(await storage.list('commands')).toHaveLength(2);

    connectivity.set('online');
    await engine.sync();
    expect(execute).toHaveBeenCalledTimes(1);
    expect(await storage.list('commands')).toEqual([]);
  });

  it('changes nothing when the new command cannot be stored', async () => {
    const storage = await seed(stored({ attempts: 1 }));
    const { engine, events } = setup({ storage });
    await engine.restore();
    const before = engine.queue.list();
    vi.spyOn(storage, 'set').mockRejectedValueOnce(new Error('quota'));
    await expect(engine.edit('a', visit('9'))).rejects.toThrow('quota');
    expect(engine.queue.list()).toEqual(before);
    expect(await storage.list('commands')).toEqual(before);
    expect(events).toEqual([]);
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
