import { describe, expect, it } from 'vitest';

import type { Command } from '../../../commands/command';
import { hasLaneFollowers } from '../../../engine/lifecycle/lane-followers';

function command(sequence: number, patch: Partial<Command> = {}): Command {
  return {
    id: `c${sequence}`,
    type: 'save',
    payload: null,
    status: 'pending',
    attempts: 0,
    createdAt: 0,
    sequence,
    ...patch,
  };
}

const handled = () => true;

describe('hasLaneFollowers', () => {
  it('counts any later command in FIFO order', () => {
    const first = command(1, { lane: 'a' });
    const commands = [first, command(2, { lane: 'b' })];

    expect(hasLaneFollowers(first, commands, 'fifo', handled)).toBe(true);
    expect(hasLaneFollowers(commands[1]!, commands, 'fifo', handled)).toBe(
      false,
    );
  });

  it('counts only later commands of the same lane in lanes order', () => {
    const first = command(1, { lane: 'a' });
    const other = [first, command(2, { lane: 'b' })];
    const same = [first, command(2, { lane: 'a' })];

    expect(hasLaneFollowers(first, other, 'lanes', handled)).toBe(false);
    expect(hasLaneFollowers(first, same, 'lanes', handled)).toBe(true);
  });

  it('counts a later command still waiting for its handler as a follower', () => {
    const first = command(1, { lane: 'a' });
    const waiting = [first, command(2, { type: 'unknown' })];

    expect(hasLaneFollowers(first, waiting, 'lanes', () => false)).toBe(true);
    expect(hasLaneFollowers(first, waiting, 'lanes', handled)).toBe(false);
  });
});
