import { describe, expect, it, vi } from 'vitest';

import { ListenerSet } from '../../shared/listener-set';

describe('ListenerSet', () => {
  it('isolates a failing listener and reports its error', () => {
    const report = vi.fn();
    const listeners = new ListenerSet<[number]>(report);
    const after = vi.fn();
    const failure = new Error('listener');
    listeners.add(() => {
      throw failure;
    });
    listeners.add(after);

    expect(() => listeners.notify(7)).not.toThrow();
    expect(report).toHaveBeenCalledWith(failure);
    expect(after).toHaveBeenCalledWith(7);
  });

  it('removes listeners idempotently and lets one unsubscribe during notify', () => {
    const listeners = new ListenerSet();
    const second = vi.fn();
    const stopFirst = listeners.add(() => stopFirst());
    listeners.add(second);

    listeners.notify();
    stopFirst();
    listeners.notify();
    expect(second).toHaveBeenCalledTimes(2);
    expect(listeners.size).toBe(1);
  });

  it('rethrows asynchronously by default', async () => {
    const queued = vi
      .spyOn(globalThis, 'queueMicrotask')
      .mockImplementation(() => undefined);
    const listeners = new ListenerSet();
    listeners.add(() => {
      throw new Error('late');
    });
    listeners.notify();
    expect(queued).toHaveBeenCalledTimes(1);
    queued.mockRestore();
  });
});
