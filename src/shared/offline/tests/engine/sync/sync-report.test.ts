import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  MemoryStorage,
  OfflineEngine,
  type EngineEvent,
  type FailureKind,
  type OfflineEngineOptions,
} from '../../../index';
import { FakeNetwork } from '../../connectivity/fake-network';

const engines: OfflineEngine[] = [];
afterEach(() => {
  engines.splice(0).forEach((engine) => engine.dispose());
  vi.useRealTimers();
});

function setup(options: Partial<OfflineEngineOptions> = {}) {
  let sequence = 0;
  const connectivity = new FakeNetwork('online');
  const engine = new OfflineEngine({
    storage: new MemoryStorage(),
    connectivity,
    sync: { mode: 'manual', order: 'lanes' },
    generateId: () => `c${++sequence}`,
    classifyError: (error) => (error as Error).message as FailureKind,
    ...options,
  });
  const events: EngineEvent[] = [];
  engine.subscribe((event) => events.push(event));
  engines.push(engine);
  return { engine, connectivity, events };
}

describe('SyncReport', () => {
  it('resolves sync with the IDs of each outcome and the pass times', async () => {
    vi.useFakeTimers({ now: 1_000 });
    const { engine, events, connectivity } = setup({
      expiry: { maxAgeMs: 500, action: 'discard' },
    });
    connectivity.set('offline');
    engine.define({
      type: 'save',
      lane: (payload: string) => payload,
      execute: async (payload: string) => {
        if (payload !== 'ok') throw new Error(payload);
        return payload;
      },
    });
    engine.define({
      type: 'old',
      execute: vi.fn(),
      lane: () => 'old',
      expiry: { maxAgeMs: 100, action: 'discard' },
    });
    await engine.enqueue('old', 'x');
    await engine.enqueue('save', 'ok');
    await engine.enqueue('save', 'transient');
    await engine.enqueue('save', 'validation');
    // Without running timers: the expiry happens at the start of the pass.
    vi.setSystemTime(1_200);

    connectivity.set('online');
    const pass = engine.sync();
    expect(engine.sync()).toBe(pass);
    const report = await pass;
    expect(report).toEqual({
      startedAt: 1_200,
      finishedAt: expect.any(Number),
      completed: ['c2'],
      retryScheduled: ['c3'],
      failed: { validation: ['c4'] },
      expired: ['c1'],
    });
    expect(report.finishedAt).toBeGreaterThanOrEqual(report.startedAt);
    expect(events.at(-1)).toEqual({ type: 'syncCompleted', report });
  });

  it('delivers the report of automatic passes that nobody awaited', async () => {
    const { engine, events } = setup({ sync: { mode: 'automatic' } });
    engine.define({ type: 'save', execute: async () => 'done' });
    await engine.enqueue('save', 'x');

    await vi.waitFor(() =>
      expect(events).toContainEqual({
        type: 'syncCompleted',
        report: expect.objectContaining({ completed: ['c1'] }),
      }),
    );
  });

  it('reports an empty pass, and an empty report after dispose', async () => {
    const { engine } = setup();
    expect(await engine.sync()).toMatchObject({
      completed: [],
      retryScheduled: [],
      failed: {},
      expired: [],
    });
    engine.dispose();
    expect((await engine.sync()).completed).toEqual([]);
  });
});
