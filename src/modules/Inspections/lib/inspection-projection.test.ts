import { describe, expect, it } from 'vitest';

import type { Command } from '@shared/offline';

import type { IInspection } from '../types';

import { InspectionCommandType } from './inspection-command-types';
import { InspectionProjection } from './inspection-projection';

let sequence = 0;
function command(
  type: string,
  payload: unknown,
  status: Command['status'] = 'pending',
): Command {
  sequence += 1;
  return {
    id: `c${sequence}`,
    type,
    payload,
    status,
    attempts: 0,
    createdAt: sequence,
    sequence,
  };
}

const stored: IInspection = {
  id: 'server-1',
  uid: 'a',
  siteId: '1',
  technicianId: 't1',
  status: 'in-progress',
  startedAt: '2026-12-20T10:00:00.000Z',
  answers: { '1': { result: 'conforming', note: '' } },
};

describe('InspectionProjection', () => {
  it('shows an inspection created offline with its answers and completion', () => {
    const views = InspectionProjection.apply(
      [],
      [
        command(InspectionCommandType.CREATE, {
          uid: 'b',
          siteId: '2',
          technicianId: 't1',
          startedAt: '2026-12-23T09:00:00.000Z',
        }),
        command(InspectionCommandType.ANSWER, {
          uid: 'b',
          technicianId: 't1',
          itemId: '1',
          result: 'non-conforming',
          note: 'Vencido',
        }),
        command(InspectionCommandType.COMPLETE, {
          uid: 'b',
          technicianId: 't1',
          completedAt: '2026-12-23T09:30:00.000Z',
        }),
      ],
      't1',
    );

    expect(views).toEqual([
      {
        uid: 'b',
        siteId: '2',
        technicianId: 't1',
        startedAt: '2026-12-23T09:00:00.000Z',
        status: 'completed',
        completedAt: '2026-12-23T09:30:00.000Z',
        answers: { '1': { result: 'non-conforming', note: 'Vencido' } },
        pendingCount: 3,
        hasFailure: false,
      },
    ]);
  });

  it('applies pending answers over the server state in queue order', () => {
    const [view] = InspectionProjection.apply(
      [stored],
      [
        command(InspectionCommandType.ANSWER, {
          uid: 'a',
          technicianId: 't1',
          itemId: '1',
          result: 'not-applicable',
          note: '',
        }),
        command(
          InspectionCommandType.ANSWER,
          {
            uid: 'a',
            technicianId: 't1',
            itemId: '1',
            result: 'non-conforming',
            note: 'Corrigir',
          },
          'failed',
        ),
      ].reverse(),
      't1',
    );

    expect(view.answers['1']).toEqual({
      result: 'non-conforming',
      note: 'Corrigir',
    });
    expect(view).toMatchObject({ id: 'server-1', pendingCount: 2 });
    expect(view.hasFailure).toBe(true);
    expect(stored.answers['1'].result).toBe('conforming');
  });

  it('ignores other modules, other technicians and unknown inspections', () => {
    const views = InspectionProjection.apply(
      [stored, { ...stored, uid: 'other', technicianId: 't2' }],
      [
        command('users.delete', '7'),
        command(InspectionCommandType.ANSWER, {
          uid: 'missing',
          technicianId: 't1',
          itemId: '1',
          result: 'conforming',
          note: '',
        }),
      ],
      't1',
    );

    expect(views.map(({ uid, pendingCount }) => [uid, pendingCount])).toEqual([
      ['a', 0],
    ]);
  });

  it('keeps the server version when a create is replayed after it arrived', () => {
    const [view] = InspectionProjection.apply(
      [stored],
      [
        command(InspectionCommandType.CREATE, {
          uid: 'a',
          siteId: '1',
          technicianId: 't1',
          startedAt: stored.startedAt,
        }),
      ],
      't1',
    );

    expect(view.answers).toEqual(stored.answers);
    expect(view.pendingCount).toBe(1);
  });

  it('lists the newest inspection first', () => {
    const views = InspectionProjection.apply(
      [stored, { ...stored, uid: 'newer', startedAt: '2026-12-22T00:00:00Z' }],
      [],
      't1',
    );

    expect(views.map(({ uid }) => uid)).toEqual(['newer', 'a']);
  });
});
