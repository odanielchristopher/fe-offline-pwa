import { describe, expect, it } from 'vitest';

import {
  isProblem,
  SEVERITY,
  STATES,
} from '../../../../devtools/react/presentation/states';

describe('SEVERITY', () => {
  it('lists every state exactly once', () => {
    expect([...SEVERITY].sort()).toEqual(Object.keys(STATES).sort());
  });

  it('puts the problem states before the others', () => {
    const problems = SEVERITY.filter(isProblem);
    expect(SEVERITY.slice(0, problems.length)).toEqual(problems);
  });
});

describe('isProblem', () => {
  it('flags the states that need attention', () => {
    expect(SEVERITY.filter(isProblem)).toEqual([
      'failed',
      'waiting-for-handler',
      'waiting-for-lane',
      'waiting-for-migration',
      'backoff',
    ]);
  });
});
