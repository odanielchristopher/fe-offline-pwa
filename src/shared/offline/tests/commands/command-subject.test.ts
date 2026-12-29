import { describe, expect, it } from 'vitest';

import type { CommandSubject } from '../../commands/command';
import { selectAddress } from '../../commands/command-subject';

type Visit = { uid: string; site: string };
const visit: Visit = { uid: '42', site: '9' };
const subject = ({ uid }: Visit) => ({ entity: 'visit', id: uid });

describe('selectAddress', () => {
  it('derives the lane from the subject', () => {
    expect(selectAddress(visit, 'c1', { subject })).toEqual({
      subject: { entity: 'visit', id: '42' },
      lane: 'visit:42',
    });
  });

  it('prefers a declared lane over the subject', () => {
    expect(
      selectAddress(visit, 'c1', { subject, lane: ({ site }) => site }),
    ).toEqual({ subject: { entity: 'visit', id: '42' }, lane: '9' });
  });

  it('selects by command ID and leaves out what the type does not declare', () => {
    expect(
      selectAddress(visit, 'c1', {
        subject: (_payload, id) => ({ entity: 'visit', id }),
      }).lane,
    ).toBe('visit:c1');
    expect(selectAddress(visit, 'c1', { lane: () => 'x' })).toEqual({
      lane: 'x',
    });
    expect(selectAddress(visit, 'c1', {})).toEqual({});
  });

  it('never gives two subjects the same lane', () => {
    const lane = (value: CommandSubject) =>
      selectAddress(null, 'c1', { subject: () => value }).lane;
    expect(lane({ entity: 'a:b', id: 'c' })).not.toBe(
      lane({ entity: 'a', id: 'b:c' }),
    );
  });

  it('stores only the known fields', () => {
    const extra = { entity: 'visit', id: '1', name: 'Ana' };
    expect(selectAddress(null, 'c1', { subject: () => extra }).subject).toEqual(
      { entity: 'visit', id: '1' },
    );
  });

  it.each([
    ['a numeric id', { entity: 'visit', id: 42 }],
    ['an empty id', { entity: 'visit', id: '' }],
    ['no entity', { id: '42' }],
    ['no subject', undefined],
  ])('rejects %s', (_case, value) => {
    expect(() =>
      selectAddress(null, 'c1', { subject: () => value as CommandSubject }),
    ).toThrow('non-empty string entity and id');
  });
});
