import { describe, expect, it } from 'vitest';

import type { Command } from '../../commands/command';
import { CommandRegistry } from '../../engine/command-registry';
import { EligibilityEvaluator } from '../../engine/eligibility-evaluator';

let sequence = 0;
function command(patch: Partial<Command> = {}): Command {
  sequence += 1;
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

function registry(withLane = false) {
  const registered = new CommandRegistry(() => undefined);
  registered.define({
    type: 'save',
    execute: () => undefined,
    lane: withLane ? () => 'x' : undefined,
  });
  return registered;
}

describe('EligibilityEvaluator', () => {
  it('sends only lane heads and reports followers as queued', () => {
    const evaluator = new EligibilityEvaluator(registry(), 'lanes');
    const a1 = command({ lane: 'a' });
    const a2 = command({ lane: 'a' });
    const b1 = command({ lane: 'b', status: 'failed' });
    const b2 = command({ lane: 'b' });
    const input = {
      queue: { commands: [a1, a2, b1, b2], sendingIds: [] },
      gate: undefined,
      now: 0,
    };

    expect(evaluator.readyHeads(input).ready).toEqual([a1]);
    const result = evaluator.inspect(input);
    expect(result.commands.map(({ eligibility }) => eligibility)).toEqual([
      { state: 'ready' },
      { state: 'queued', blockerId: a1.id },
      { state: 'failed' },
      { state: 'queued', blockerId: b1.id },
    ]);
    expect(result.lanes).toEqual([
      { lane: 'a', headId: a1.id, commandIds: [a1.id, a2.id], state: 'ready' },
      { lane: 'b', headId: b1.id, commandIds: [b1.id, b2.id], state: 'failed' },
    ]);
  });

  it('treats global FIFO as one lane even when commands have lanes', () => {
    const evaluator = new EligibilityEvaluator(registry());
    const first = command({ lane: 'a' });
    const second = command({ lane: 'b' });
    const result = evaluator.inspect({
      queue: { commands: [first, second], sendingIds: [first.id] },
      gate: undefined,
      now: 0,
    });
    expect(result.lanes).toEqual([
      {
        lane: null,
        headId: first.id,
        commandIds: [first.id, second.id],
        state: 'sending',
      },
    ]);
    expect(result.ready).toEqual([]);
  });

  it('applies the gate after handler checks and keeps the earliest backoff', () => {
    const evaluator = new EligibilityEvaluator(registry(true), 'lanes');
    const unknown = command({ type: 'missing', lane: 'u' });
    const unassigned = command();
    const later = command({ lane: 'l', nextAttemptAt: 50 });
    const sooner = command({ lane: 's', nextAttemptAt: 20 });
    const queue = {
      commands: [unknown, unassigned, later, sooner],
      sendingIds: [],
    };

    const paused = evaluator.inspect({
      queue,
      gate: { state: 'paused' },
      now: 0,
    });
    expect(paused.commands.map(({ eligibility }) => eligibility.state)).toEqual(
      ['waiting-for-handler', 'waiting-for-lane', 'paused', 'paused'],
    );
    expect(
      evaluator.readyHeads({ queue, gate: { state: 'paused' }, now: 0 }),
    ).toEqual({ ready: [], nextAttemptAt: null });

    const open = evaluator.readyHeads({ queue, gate: undefined, now: 30 });
    expect(open).toEqual({ ready: [sooner], nextAttemptAt: 50 });
  });
});
