import { describe, expect, it } from 'vitest';

import type { Command } from '../../commands/command';
import { waitsForItself } from '../../commands/wait-cycle';

/** A write about `record`, in its lane, that depends on `needs`. */
function write(
  sequence: number,
  record: string,
  needs: Record<string, number> = {},
): Command {
  return {
    id: `c${sequence}`,
    type: 'save',
    payload: null,
    status: 'pending',
    attempts: 0,
    createdAt: 0,
    sequence,
    subject: { entity: 'record', id: record },
    lane: `record:${record}`,
    dependsOn: Object.entries(needs).map(([id, upTo]) => ({
      entity: 'record',
      id,
      upTo,
    })),
  };
}

describe('waitsForItself', () => {
  it('accepts a chain that ends', () => {
    const queue = [write(1, 'a'), write(2, 'b', { a: 1 }), write(3, 'c')];
    expect(waitsForItself(write(3, 'c', { b: 2, a: 1 }), queue)).toBe(false);
    expect(waitsForItself(write(3, 'c'), queue)).toBe(false);
  });

  it('finds a cycle through several records', () => {
    const queue = [
      write(1, 'a'),
      write(2, 'b', { a: 1 }),
      write(3, 'c', { b: 2 }),
    ];
    expect(waitsForItself(write(1, 'a', { c: 3 }), queue)).toBe(true);
  });

  it('finds a cycle through the order of a lane', () => {
    // c3 waits for c2 only because it comes after it in the lane of b.
    const queue = [write(1, 'a'), write(2, 'b', { a: 1 }), write(3, 'b')];
    expect(waitsForItself(write(1, 'a', { b: 3 }), queue)).toBe(true);
  });

  it('ignores writes beyond the limit of each dependency', () => {
    const queue = [write(1, 'a'), write(2, 'b'), write(3, 'b', { a: 1 })];
    expect(waitsForItself(write(1, 'a', { b: 2 }), queue)).toBe(false);
    expect(waitsForItself(write(1, 'a', { b: 3 }), queue)).toBe(true);
  });
});
