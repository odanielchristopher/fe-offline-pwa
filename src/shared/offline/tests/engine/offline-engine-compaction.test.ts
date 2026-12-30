import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  MemoryStorage,
  OfflineEngine,
  type Command,
  type CommandCompaction,
  type EngineEvent,
  type OfflineEngineOptions,
} from '../../index';
import { FakeNetwork } from '../connectivity/fake-network';

const engines: OfflineEngine[] = [];
afterEach(() => {
  engines.splice(0).forEach((engine) => engine.dispose());
  vi.useRealTimers();
});

type Answer = { uid: string; item: string; value: string };
const subject = ({ uid }: Answer) => ({ entity: 'visit', id: uid });
const answer = (item: string, value: string, uid = '42'): Answer => ({
  uid,
  item,
  value,
});
const byItem = (previous: Answer, next: Answer) =>
  previous.item === next.item ? next : undefined;

/** An offline engine whose type `answer` compacts and `complete` does not. */
function setup(
  compact: CommandCompaction<Answer> = 'latest',
  options: Partial<OfflineEngineOptions> = {},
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
  const events: EngineEvent[] = [];
  engine.subscribe((event) => events.push(event));
  const execute = vi.fn(async (payload: Answer) => payload.value);
  engine.define({ type: 'answer', subject, compact, execute });
  engine.define({ type: 'complete', subject, execute });
  const contents = () =>
    engine.queue.list().map(({ payload }) => {
      const { item, value } = payload as Answer;
      return `${item}=${value}`;
    });
  return { engine, storage, connectivity, events, execute, contents };
}

function stored(id: string, fields: Partial<Command> = {}): Command {
  return {
    id,
    type: 'answer',
    payload: answer('1', 'a'),
    status: 'pending',
    attempts: 0,
    createdAt: Date.now(),
    sequence: 1,
    subject: { entity: 'visit', id: '42' },
    lane: 'visit:42',
    ...fields,
  };
}

async function seed(...commands: Command[]) {
  const storage = new MemoryStorage();
  for (const command of commands) {
    await storage.set('commands', command.id, command);
  }
  return storage;
}

describe('compaction', () => {
  it('keeps every command unless the type declares it', async () => {
    const { engine, contents } = setup();
    await engine.enqueue('complete', answer('1', 'a'));
    await engine.enqueue('complete', answer('1', 'b'));
    expect(contents()).toEqual(['1=a', '1=b']);
  });

  it('keeps the ID and position, and stores the latest payload once', async () => {
    const { engine, storage, events, contents } = setup();
    const first = await engine.enqueue('answer', answer('1', 'a'));
    await engine.enqueue('answer', answer('1', 'x', '77'));
    const write = vi.spyOn(storage, 'set');

    const result = await engine.enqueue('answer', answer('1', 'b'));
    expect(result).toEqual({
      ...first,
      payload: answer('1', 'b'),
      createdAt: result.createdAt,
    });
    expect(contents()).toEqual(['1=b', '1=x']);
    expect(write).toHaveBeenCalledExactlyOnceWith('commands', first.id, result);
    expect(events).toEqual([{ type: 'compacted', command: result }]);
  });

  it('goes on searching when the function keeps two writes apart', async () => {
    const { engine, contents } = setup(byItem);
    for (const [item, value] of ['1a', '2b', '1c', '3d', '2e']) {
      await engine.enqueue('answer', answer(item!, value!));
    }
    expect(contents()).toEqual(['1=c', '2=e', '3=d']);
  });

  it('stores what the function returns', async () => {
    const { engine, contents } = setup((previous, next) => ({
      ...next,
      value: previous.value + next.value,
    }));
    await engine.enqueue('answer', answer('1', 'a'));
    await engine.enqueue('answer', answer('1', 'b'));
    expect(contents()).toEqual(['1=ab']);
  });

  it('never merges subjects taken from the command ID', async () => {
    const { engine } = setup();
    engine.define({
      type: 'create',
      subject: (_: string, { commandId }) => ({
        entity: 'visit',
        id: commandId,
      }),
      compact: 'latest',
      execute: vi.fn(),
    });
    await engine.enqueue('create', 'a');
    await engine.enqueue('create', 'b');
    expect(engine.queue.list()).toHaveLength(2);
  });

  it('gives every caller of send the same result', async () => {
    const { engine, connectivity, execute } = setup();
    const results = ['a', 'b'].map((value) =>
      engine.send('answer', answer('1', value)),
    );
    await vi.waitFor(() =>
      expect(engine.queue.list()[0]?.payload).toEqual(answer('1', 'b')),
    );
    connectivity.set('online');
    await engine.sync();
    expect(await Promise.all(results)).toEqual(['b', 'b']);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('gives every caller of send the same error', async () => {
    const { engine, connectivity, execute } = setup();
    execute.mockRejectedValue(new Error('invalid'));
    const settled = Promise.allSettled(
      ['a', 'b'].map((value) => engine.send('answer', answer('1', value))),
    );
    await vi.waitFor(() =>
      expect(engine.queue.list()[0]?.payload).toEqual(answer('1', 'b')),
    );
    connectivity.set('online');
    await engine.sync();
    for (const outcome of await settled) {
      expect(outcome).toMatchObject({ reason: { message: 'invalid' } });
    }
  });

  it('counts the validity from the last write', async () => {
    vi.useFakeTimers({ now: 0 });
    const { engine } = setup('latest', {
      expiry: { maxAgeMs: 1_000, action: 'fail' },
    });
    await engine.enqueue('answer', answer('1', 'a'));
    await vi.advanceTimersByTimeAsync(900);
    await engine.enqueue('answer', answer('1', 'b'));
    await vi.advanceTimersByTimeAsync(900);
    expect(engine.queue.list()[0]?.status).toBe('pending');
    await vi.advanceTimersByTimeAsync(100);
    expect(engine.queue.list()[0]?.lastError?.kind).toBe('expired');
  });
});

describe('compaction stops', () => {
  it('at another type of the same subject', async () => {
    const { engine, contents } = setup();
    await engine.enqueue('answer', answer('1', 'a'));
    await engine.enqueue('complete', answer('-', 'done'));
    await engine.enqueue('answer', answer('1', 'b'));
    expect(contents()).toEqual(['1=a', '-=done', '1=b']);
  });

  it('at another subject in global FIFO', async () => {
    const { engine, contents } = setup('latest', { sync: { mode: 'manual' } });
    await engine.enqueue('answer', answer('1', 'a'));
    await engine.enqueue('answer', answer('1', 'x', '77'));
    await engine.enqueue('answer', answer('1', 'b'));
    expect(contents()).toEqual(['1=a', '1=x', '1=b']);
  });

  it.each<[string, Partial<Command>]>([
    ['already sent', { attempts: 1 }],
    ['failed', { status: 'failed' }],
    ['of another payload version', { version: 2 }],
  ])('at a command %s', async (_name, fields) => {
    const { engine } = setup('latest', {
      storage: await seed(stored('a', fields)),
    });
    await engine.enqueue('answer', answer('1', 'b'));
    const [first, second] = engine.queue.list();
    expect(first).toMatchObject({ id: 'a', payload: answer('1', 'a') });
    expect(second).toMatchObject({ payload: answer('1', 'b') });
  });

  it('at a command past its validity that was not failed yet', async () => {
    vi.useFakeTimers({ now: 0 });
    const { engine } = setup('latest', {
      expiry: { maxAgeMs: 1_000, action: 'fail' },
    });
    const { id } = await engine.enqueue('answer', answer('1', 'a'));
    // The clock moves without running the timer that fails the command.
    vi.setSystemTime(2_000);
    expect(engine.queue.get(id)?.status).toBe('pending');
    const next = await engine.enqueue('answer', answer('1', 'b'));
    expect(next.id).not.toBe(id);
    expect(engine.queue.get(id)?.payload).toEqual(answer('1', 'a'));
  });

  it('at a command that is being sent', async () => {
    const { engine, connectivity, execute, contents } = setup();
    let finish!: (value: string) => void;
    execute.mockImplementationOnce(
      () => new Promise<string>((resolve) => (finish = resolve)),
    );
    await engine.enqueue('answer', answer('1', 'a'));
    connectivity.set('online');
    const syncing = engine.sync();
    await vi.waitFor(() => expect(execute).toHaveBeenCalled());
    await engine.enqueue('answer', answer('1', 'b'));
    expect(contents()).toEqual(['1=a', '1=b']);
    finish('a');
    await syncing;
  });

  it('at a command whose lane is still unknown', async () => {
    const { engine } = setup('latest', {
      storage: await seed(
        stored('a'),
        stored('b', {
          type: 'undeclared',
          sequence: 2,
          subject: undefined,
          lane: undefined,
        }),
      ),
    });
    await engine.enqueue('answer', answer('1', 'b'));
    expect(engine.queue.list()).toHaveLength(3);
  });
});

describe('compaction refusals', () => {
  it.each<[string, CommandCompaction<Answer>, string]>([
    [
      'throws',
      () => {
        throw new Error('cannot merge');
      },
      'cannot merge',
    ],
    [
      'changes the subject',
      (previous, next) => {
        previous.uid = '77';
        return { ...next, uid: '77' };
      },
      'cannot move to another subject or lane',
    ],
    [
      'returns a promise',
      (async (_: Answer, next: Answer) => next) as never,
      'must be synchronous',
    ],
    ['returns no JSON', () => ({ count: 1n }) as never, 'BigInt'],
  ])('rejects the write when the function %s', async (_, compact, message) => {
    const { engine, storage, events } = setup(compact);
    await engine.enqueue('answer', answer('1', 'a'));
    const before = structuredClone(engine.queue.list());
    await expect(engine.send('answer', answer('1', 'b'))).rejects.toThrow(
      message,
    );
    expect(engine.queue.list()).toEqual(before);
    expect(await storage.list('commands')).toEqual(before);
    expect(events).toEqual([]);
  });
});
