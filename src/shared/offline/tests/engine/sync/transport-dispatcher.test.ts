import { describe, expect, it } from 'vitest';

import type { Command } from '../../../commands/command';
import {
  BatchSyncTransport,
  type SyncResult,
} from '../../../engine/sync/sync-transport';
import { TransportDispatcher } from '../../../engine/sync/transport-dispatcher';

const item = (id: string) => ({
  command: {
    id,
    type: 'save',
    payload: null,
    status: 'pending',
    attempts: 0,
    createdAt: 0,
    sequence: 1,
  } satisfies Command,
  execute: () => undefined,
  resolveId: (_entity: string, id: string) => id,
});

function dispatcher(results: () => Promise<readonly SyncResult[]>) {
  return new TransportDispatcher(new BatchSyncTransport(results, 3));
}

describe('TransportDispatcher', () => {
  it('returns outcomes in the order of the items', async () => {
    const outcomes = await dispatcher(async () => [
      { id: 'b', status: 'success', result: 2 },
      { id: 'a', status: 'error', error: 'no' },
    ]).send([item('a'), item('b')]);
    expect(outcomes.map(({ id, status }) => [id, status])).toEqual([
      ['a', 'error'],
      ['b', 'success'],
    ]);
  });

  it('fails every item with the error a rejected send throws', async () => {
    const failure = new Error('down');
    const outcomes = await dispatcher(() => Promise.reject(failure)).send([
      item('a'),
      item('b'),
    ]);
    expect(outcomes).toEqual([
      { id: 'a', status: 'error', error: failure },
      { id: 'b', status: 'error', error: failure },
    ]);
  });

  it.each([
    ['a missing result', [{ id: 'a', status: 'success', result: 1 }]],
    [
      'a duplicated ID',
      [
        { id: 'a', status: 'success', result: 1 },
        { id: 'a', status: 'success', result: 1 },
      ],
    ],
    [
      'an invalid result',
      [
        { id: 'a', status: 'success', result: 1 },
        { id: 'b', status: 'error' },
      ],
    ],
  ])('fails the batch as transient on %s', async (_, results) => {
    const outcomes = await dispatcher(
      async () => results as readonly SyncResult[],
    ).send([item('a'), item('b')]);
    expect(outcomes.map(({ kind }) => kind)).toEqual([
      'transient',
      'transient',
    ]);
  });
});
