import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

import {
  MemoryStorage,
  OfflineEngine,
  type Command,
  type EngineEventOf,
} from '../../index';
import { FakeNetwork } from '../connectivity/fake-network';

const engines: OfflineEngine[] = [];
afterEach(() => engines.splice(0).forEach((engine) => engine.dispose()));

function setup() {
  const engine = new OfflineEngine({
    storage: new MemoryStorage(),
    connectivity: new FakeNetwork('online'),
    sync: { mode: 'manual' },
  });
  engines.push(engine);
  engine.define({ type: 'notes.save', execute: () => 'saved' });
  return engine;
}

describe('OfflineEngine.on', () => {
  it('delivers only the events of the given type', async () => {
    const engine = setup();
    const completed = vi.fn();
    const all: string[] = [];
    engine.on('completed', completed);
    engine.subscribe(({ type }) => all.push(type));

    await engine.enqueue('notes.save', { text: 'a' });
    await engine.sync();

    expect(completed).toHaveBeenCalledOnce();
    expect(completed.mock.calls[0]![0]).toMatchObject({
      type: 'completed',
      result: 'saved',
    });
    expect(all).toContain('dispatched');
  });

  it('stops only the listener whose subscription was cancelled', async () => {
    const engine = setup();
    const listener = vi.fn();
    const stopFirst = engine.on('completed', listener);
    engine.on('completed', listener);

    stopFirst();
    stopFirst();
    await engine.enqueue('notes.save', { text: 'a' });
    await engine.sync();

    expect(listener).toHaveBeenCalledOnce();
  });

  it('infers the fields of the event, also for types declared together', () => {
    const engine = setup();
    engine.on('completed', (event) => {
      expectTypeOf(event.type).toEqualTypeOf<'completed'>();
      expectTypeOf(event.awaited).toEqualTypeOf<boolean>();
    });
    engine.on('failed', (event) => {
      expectTypeOf(event.type).toEqualTypeOf<'failed'>();
      expectTypeOf(event.command).toEqualTypeOf<Command>();
      expectTypeOf(event.error).toEqualTypeOf<unknown>();
    });
    expectTypeOf<EngineEventOf<'syncError'>>().not.toHaveProperty('command');
  });
});
