import { describe, expect, it } from 'vitest';

import type { Command } from '../../commands/command';
import { InspectionHistory } from '../../devtools/inspection-history';

const command: Command = {
  id: 'c1',
  type: 'save',
  payload: { secret: 'hidden' },
  status: 'failed',
  attempts: 2,
  createdAt: 0,
  sequence: 1,
  lane: 'a',
  lastError: { kind: 'conflict', name: 'Error', message: 'hidden' },
};

describe('InspectionHistory', () => {
  it('keeps metadata only and the failure kind for failures', () => {
    const history = new InspectionHistory('lanes');
    history.record('dispatched', { ...command, attempts: 3 }, 10);
    history.record('failed', command, 11);
    expect(history.list()).toEqual([
      {
        sequence: 1,
        at: 10,
        action: 'dispatched',
        commandId: 'c1',
        commandSequence: 1,
        commandType: 'save',
        lane: 'a',
        attempts: 3,
        failureKind: undefined,
      },
      expect.objectContaining({ action: 'failed', failureKind: 'conflict' }),
    ]);
    expect(JSON.stringify(history.list())).not.toContain('hidden');
  });

  it('keeps the previous ID of an edited command', () => {
    const history = new InspectionHistory('lanes');
    history.record('edited', command, 10, 'c0');
    expect(history.list()).toEqual([
      expect.objectContaining({
        action: 'edited',
        commandId: 'c1',
        previousId: 'c0',
      }),
    ]);
  });

  it('records the two IDs of a record and nothing else', () => {
    const history = new InspectionHistory('lanes');
    const ids = { entity: 'site', localId: 'tmp-1', serverId: '42' };
    const event = { type: 'serverIdAssigned', ...ids };
    history.recordServerId(event, 10);
    expect(history.list()).toEqual([
      { sequence: 1, at: 10, action: 'server-id-assigned', ...ids },
    ]);
  });

  it('drops the oldest entries beyond the limit and hides lanes in FIFO', () => {
    const history = new InspectionHistory('fifo', 3);
    const before = history.list();
    for (let index = 0; index < 5; index++)
      history.record('enqueued', command, index);
    expect(history.list()).not.toBe(before);
    expect(history.list().map(({ sequence }) => sequence)).toEqual([3, 4, 5]);
    expect(history.list()).toEqual(
      Array(3).fill(expect.objectContaining({ lane: null })),
    );
  });
});
