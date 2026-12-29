import { describe, expect, it } from 'vitest';

import type { Command } from '../../../../commands/command';
import { matchesQueue } from '../../../../devtools/react/storage/storage-comparison';

const command = (id: string, patch: Partial<Command> = {}): Command => ({
  id,
  type: 'save',
  payload: { name: id },
  status: 'pending',
  attempts: 0,
  createdAt: 0,
  sequence: 1,
  ...patch,
});

describe('matchesQueue', () => {
  const queue = [command('a', { lane: 'x' }), command('b')];

  it('matches the same commands in the same order', () => {
    expect(
      matchesQueue([command('a', { lane: 'x' }), command('b')], queue),
    ).toBe(true);
  });

  it('ignores the payload', () => {
    expect(
      matchesQueue(
        [command('a', { lane: 'x', payload: 'other' }), command('b')],
        queue,
      ),
    ).toBe(true);
  });

  it.each([
    ['status', [command('a', { lane: 'x', status: 'failed' }), command('b')]],
    ['attempts', [command('a', { lane: 'x', attempts: 1 }), command('b')]],
    ['lane', [command('a'), command('b')]],
    ['order', [command('b'), command('a', { lane: 'x' })]],
    ['size', [command('a', { lane: 'x' })]],
  ])('tells a different %s apart', (_, stored) => {
    expect(matchesQueue(stored, queue)).toBe(false);
  });
});
