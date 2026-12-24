import { describe, expect, it, vi } from 'vitest';

import { CommandQueue } from '../../../commands/command-queue';
import { CommandRegistry } from '../../../engine/command-registry';
import { EligibilityEvaluator } from '../../../engine/sync/eligibility-evaluator';
import { SyncPauseSource } from '../../../engine/sync/sync-pause-source';
import { SyncReadiness } from '../../../engine/sync/sync-readiness';
import { MemoryStorage } from '../../../storage/memory-storage';
import { FakeNetwork } from '../../connectivity/fake-network';

class FixedPause extends SyncPauseSource {
  paused = false;
  getSnapshot(): boolean {
    return this.paused;
  }
  subscribe(): () => void {
    return () => undefined;
  }
}

async function setup() {
  const registry = new CommandRegistry(() => undefined);
  registry.define({ type: 'save', execute: () => undefined });
  let id = 0;
  const queue = new CommandQueue(new MemoryStorage(), {
    generateId: () => `c${++id}`,
  });
  await queue.restore();
  const connectivity = new FakeNetwork('online');
  const pause = new FixedPause();
  let running = true;
  const readiness = new SyncReadiness({
    queue,
    connectivity,
    pause,
    eligibility: new EligibilityEvaluator(registry),
    isRunning: () => running,
  });
  return {
    queue,
    connectivity,
    pause,
    readiness,
    stop: () => (running = false),
  };
}

describe('SyncReadiness', () => {
  it('names the first reason nothing may be sent', async () => {
    const { connectivity, pause, readiness, stop } = await setup();
    expect(readiness.gate()).toBeUndefined();

    stop();
    expect(readiness.gate()).toEqual({ state: 'inactive' });
    pause.paused = true;
    expect(readiness.gate()).toEqual({ state: 'paused' });
    expect(readiness.isPaused()).toBe(true);
    connectivity.set('offline');
    expect(readiness.gate()).toEqual({ state: 'offline' });
  });

  it('publishes the snapshot only when one of its values changes', async () => {
    const { queue, readiness } = await setup();
    const listener = vi.fn();
    readiness.subscribe(listener);

    expect(readiness.refresh(false)).toBeNull();
    const first = readiness.getSnapshot();
    expect(first).toEqual({
      readyCount: 0,
      nextAttemptAt: null,
      isSyncing: false,
      canDispatch: true,
    });
    readiness.refresh(false);
    expect(readiness.getSnapshot()).toBe(first);

    await queue.enqueue('save', null);
    readiness.refresh(true);
    expect(readiness.getSnapshot()).toMatchObject({
      readyCount: 1,
      isSyncing: true,
    });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('returns when the next deferred command becomes ready', async () => {
    const { queue, readiness } = await setup();
    const command = await queue.enqueue('save', null);
    await queue.update(command.id, { nextAttemptAt: Date.now() + 60_000 });

    const nextAttemptAt = readiness.refresh(false);

    expect(nextAttemptAt).toBe(queue.get(command.id)?.nextAttemptAt);
    expect(readiness.getSnapshot().readyCount).toBe(0);
  });
});
