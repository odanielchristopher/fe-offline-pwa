import { afterEach, describe, expect, it, vi } from 'vitest';

import { FakeNetwork } from './fake-network';

/** Collects listener errors instead of rethrowing them asynchronously. */
class CollectingNetwork extends FakeNetwork {
  readonly reported: unknown[] = [];

  protected override reportListenerError(error: unknown): void {
    this.reported.push(error);
  }
}

describe('ConnectivityMonitor', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('notifies listeners only when the status changes', () => {
    const monitor = new FakeNetwork('online');
    const listener = vi.fn();

    monitor.subscribe(listener);
    monitor.set('online');
    monitor.set('offline');
    monitor.set('offline');
    monitor.set('online');

    expect(listener.mock.calls).toEqual([['offline'], ['online']]);
    expect(monitor.isOnline()).toBe(true);
  });

  it('activates with the first subscriber and deactivates with the last', () => {
    const monitor = new FakeNetwork();
    const unsubscribeFirst = monitor.subscribe(vi.fn());
    const unsubscribeSecond = monitor.subscribe(vi.fn());

    expect(monitor.activations).toBe(1);
    expect(monitor.isActive()).toBe(true);

    unsubscribeFirst();
    expect(monitor.deactivations).toBe(0);

    unsubscribeSecond();
    unsubscribeSecond();
    expect(monitor.deactivations).toBe(1);
    expect(monitor.isActive()).toBe(false);
  });

  it('keeps notifying the other listeners when one of them throws', () => {
    const monitor = new CollectingNetwork('online');
    const failure = new Error('listener failed');
    const healthy = vi.fn();

    monitor.subscribe(() => {
      throw failure;
    });
    monitor.subscribe(healthy);

    expect(() => monitor.set('offline')).not.toThrow();
    expect(healthy).toHaveBeenCalledWith('offline');
    expect(monitor.getStatus()).toBe('offline');
    expect(monitor.reported).toEqual([failure]);
  });

  it('rethrows a listener error asynchronously by default', () => {
    const queued: Array<() => void> = [];
    const monitor = new FakeNetwork('online');
    const failure = new Error('listener failed');

    vi.stubGlobal('queueMicrotask', (callback: () => void) => {
      queued.push(callback);
    });
    monitor.subscribe(() => {
      throw failure;
    });

    expect(() => monitor.set('offline')).not.toThrow();
    expect(queued).toHaveLength(1);
    expect(queued[0]).toThrow(failure);
  });
});
