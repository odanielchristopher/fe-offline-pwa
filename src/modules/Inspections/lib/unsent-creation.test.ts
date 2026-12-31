import { describe, expect, it } from 'vitest';

import type { Command } from '@shared/offline';

import {
  InspectionCommandType,
  inspectionSubject,
} from './inspection-command-types';
import { findUnsentCreation } from './unsent-creation';

const creation: Command = {
  id: 'c1',
  type: InspectionCommandType.CREATE,
  payload: { uid: 'a', siteId: '1' },
  subject: inspectionSubject('a'),
  status: 'pending',
  attempts: 0,
  createdAt: 1,
  sequence: 1,
};

describe('findUnsentCreation', () => {
  it('finds the creation of the inspection among its other writes', () => {
    const answer = {
      ...creation,
      id: 'c2',
      type: InspectionCommandType.ANSWER,
    };
    const other = { ...creation, id: 'c3', subject: inspectionSubject('b') };

    expect(findUnsentCreation([other, answer, creation], 'a')).toBe(creation);
  });

  it('finds one that failed because its site was discarded', () => {
    const failed: Command = {
      ...creation,
      status: 'failed',
      lastError: { name: 'Error', message: '', kind: 'dependency' },
    };
    expect(findUnsentCreation([failed], 'a')).toBe(failed);
  });

  it.each([
    ['was already attempted', { attempts: 1 }],
    ['failed', { status: 'failed' }],
  ] as const)('ignores a creation that %s', (_reason, change) => {
    expect(
      findUnsentCreation([{ ...creation, ...change }], 'a'),
    ).toBeUndefined();
  });
});
