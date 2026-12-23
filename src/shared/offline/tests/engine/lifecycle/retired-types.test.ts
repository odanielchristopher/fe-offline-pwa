import { describe, expect, it, vi } from 'vitest';

import type { RetiredAction } from '../../../engine/engine-options';
import { RetiredTypes } from '../../../engine/lifecycle/retired-types';

describe('RetiredTypes', () => {
  it('rejects an action other than discard or fail', () => {
    expect(
      () => new RetiredTypes({ old: 'drop' as unknown as RetiredAction }),
    ).toThrow(RangeError);
  });

  it('lists the retired types', () => {
    expect(new RetiredTypes({ a: 'discard', b: 'fail' }).types).toEqual([
      'a',
      'b',
    ]);
    expect(new RetiredTypes().types).toEqual([]);
  });

  it('returns no action for a type that is not retired', () => {
    const followers = vi.fn(() => true);
    expect(new RetiredTypes({ a: 'fail' }).actionFor('b', followers)).toBe(
      undefined,
    );
    expect(followers).not.toHaveBeenCalled();
  });

  it('turns a discard into a failure when later commands follow', () => {
    const retired = new RetiredTypes({ a: 'discard', b: 'fail' });

    expect(retired.actionFor('a', () => false)).toBe('discard');
    expect(retired.actionFor('a', () => true)).toBe('fail');
    expect(retired.actionFor('b', () => false)).toBe('fail');
  });
});
