import { describe, expect, it } from 'vitest';

import type { Command } from '../../../commands/command';
import { RetryPolicy } from '../../../engine/sync/retry-policy';
import { FakeNetwork } from '../../connectivity/fake-network';

const command: Command = {
  id: 'c1',
  type: 'save',
  payload: null,
  status: 'pending',
  attempts: 0,
  createdAt: 0,
  sequence: 1,
};

describe('RetryPolicy', () => {
  it('doubles the delay up to the maximum and stops at maxAttempts', () => {
    const policy = new RetryPolicy({
      connectivity: new FakeNetwork(),
      retry: { maxAttempts: 4, initialDelayMs: 100, maxDelayMs: 300 },
    });
    let current = command;
    const delays: (number | undefined)[] = [];
    for (let index = 0; index < 4; index++) {
      const decision = policy.decide(current, new Error('x'), 'transient', 0);
      delays.push(decision.nextAttemptAt);
      current = { ...current, ...decision };
    }
    expect(delays).toEqual([100, 200, 300, undefined]);
    expect(current).toMatchObject({ attempts: 4, retryAttempts: 4 });
  });

  it('fails terminal kinds at once without counting a retry', () => {
    const policy = new RetryPolicy({ connectivity: new FakeNetwork() });
    expect(
      policy.decide(command, new TypeError('bad'), 'validation', 0),
    ).toEqual({
      kind: 'validation',
      attempts: 1,
      retryAttempts: 0,
      lastError: { kind: 'validation', name: 'TypeError', message: 'bad' },
    });
  });

  it('classifies with the application, then connectivity, then permanent', () => {
    const network = new FakeNetwork('online');
    const isNetworkError = (error: unknown) => error === 'socket';
    const policy = new RetryPolicy({ connectivity: network, isNetworkError });
    expect(policy.classify('socket', command)).toBe('network');
    expect(policy.classify('other', command)).toBe('permanent');
    network.set('offline');
    expect(policy.classify('other', command)).toBe('network');
    const custom = new RetryPolicy({
      connectivity: network,
      classifyError: () => 'conflict',
    });
    expect(custom.classify('other', command)).toBe('conflict');
  });

  it('rejects limits that are not positive integers', () => {
    expect(
      () =>
        new RetryPolicy({
          connectivity: new FakeNetwork(),
          retry: { maxAttempts: 0 },
        }),
    ).toThrow('Retry attempts must be a positive integer.');
  });
});
