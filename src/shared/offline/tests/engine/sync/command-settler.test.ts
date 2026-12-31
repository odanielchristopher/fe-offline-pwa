import { afterEach, describe, expect, it, vi } from 'vitest';

import { CommandQueue } from '../../../commands/command-queue';
import { CommandSettler } from '../../../engine/sync/command-settler';
import { RetryPolicy } from '../../../engine/sync/retry-policy';
import { SyncReportBuilder } from '../../../engine/sync/sync-report';
import type { TerminalFailure } from '../../../engine/sync/sync-types';
import { MemoryStorage } from '../../../storage/memory-storage';
import { FakeNetwork } from '../../connectivity/fake-network';

afterEach(() => {
  vi.useRealTimers();
});

async function setup(
  onTerminalFailure?: (failure: TerminalFailure) => 'retain' | 'remove',
) {
  vi.useFakeTimers({ now: 1_000 });
  const storage = new MemoryStorage();
  const queue = new CommandQueue(storage, { generateId: () => 'c1' });
  await queue.enqueue('save', { name: 'One' });
  // The sync engine counts the attempt before sending.
  await queue.update('c1', { attempts: 1 });
  const command = queue.get('c1')!;
  const lifecycle = {
    isAwaited: vi.fn(() => true),
    completed: vi.fn(),
    deferred: vi.fn(),
    failed: vi.fn(),
  };
  const assignServerId = vi.fn(async () => undefined);
  const settler = new CommandSettler({
    queue,
    retry: new RetryPolicy({
      connectivity: new FakeNetwork('online'),
      retry: { initialDelayMs: 100 },
    }),
    lifecycle,
    assignServerId,
    failDependents: vi.fn(async () => undefined),
    onTerminalFailure,
  });
  const report = new SyncReportBuilder(0);
  return {
    storage,
    queue,
    command,
    lifecycle,
    assignServerId,
    settler,
    report,
  };
}

describe('CommandSettler', () => {
  it('removes a command that succeeded and reports it completed', async () => {
    const { queue, command, lifecycle, settler, report } = await setup();

    await settler.settle(
      command,
      { id: 'c1', status: 'success', result: 'ok' },
      report,
    );

    expect(queue.list()).toEqual([]);
    expect(lifecycle.completed).toHaveBeenCalledWith(command, 'ok');
    expect(report.build(0).completed).toEqual(['c1']);
  });

  it('keeps the command when the server ID could not be stored', async () => {
    const { queue, command, lifecycle, assignServerId, settler } =
      await setup();
    assignServerId.mockRejectedValueOnce(new Error('quota'));
    await expect(
      settler.settle(command, { id: 'c1', status: 'success', result: 'ok' }),
    ).rejects.toThrow('quota');
    expect(queue.get('c1')).toBeDefined();
    expect(lifecycle.completed).not.toHaveBeenCalled();
  });

  it('schedules another attempt after a transient failure', async () => {
    const { queue, command, lifecycle, settler, report } = await setup();
    const error = new Error('busy');

    await settler.settle(
      command,
      { id: 'c1', status: 'error', error, kind: 'transient' },
      report,
    );

    expect(queue.get('c1')).toMatchObject({
      status: 'pending',
      attempts: 1,
      retryAttempts: 1,
      nextAttemptAt: 1_100,
      lastError: { kind: 'transient', message: 'busy' },
    });
    expect(lifecycle.deferred).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'c1', nextAttemptAt: 1_100 }),
      error,
    );
    expect(report.build(0).retryScheduled).toEqual(['c1']);
  });

  it('keeps a terminal failure and passes the caller state to the hook', async () => {
    const hook = vi.fn(() => 'retain' as const);
    const { queue, command, lifecycle, settler, report } = await setup(hook);
    const error = new Error('rejected');

    await settler.settle(command, { id: 'c1', status: 'error', error }, report);

    expect(queue.get('c1')).toMatchObject({
      status: 'failed',
      lastError: { kind: 'permanent' },
    });
    expect(queue.get('c1')).not.toHaveProperty('nextAttemptAt');
    expect(hook).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'permanent', error, awaited: true }),
    );
    expect(lifecycle.failed).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'c1', status: 'failed' }),
      error,
    );
    expect(report.build(0).failed).toEqual({ permanent: ['c1'] });
  });

  it('removes a terminal failure when the hook asks for it', async () => {
    const { storage, queue, command, settler } = await setup(() => 'remove');

    await settler.settle(command, {
      id: 'c1',
      status: 'error',
      error: new Error('gone'),
      kind: 'conflict',
    });

    expect(queue.list()).toEqual([]);
    expect(await storage.list('commands')).toEqual([]);
  });
});
