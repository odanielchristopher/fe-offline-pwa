import { describe, expect, it } from 'vitest';

import type { Command } from '../../../commands/command';
import { CommandRegistry } from '../../../engine/command-registry';
import {
  ExpiryEvaluator,
  validateExpiry,
} from '../../../engine/lifecycle/expiry-evaluator';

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

function registry() {
  const registered = new CommandRegistry(() => undefined);
  registered.define({ type: 'save', execute: () => undefined });
  registered.define({
    type: 'short',
    execute: () => undefined,
    expiry: { maxAgeMs: 10, action: 'discard' },
  });
  return registered;
}

const ids = (evaluation: ReturnType<ExpiryEvaluator['evaluate']>) =>
  evaluation.expired.map(({ command, action }) => [command.id, action]);

describe('ExpiryEvaluator', () => {
  it('expires nothing without a policy', () => {
    const evaluator = new ExpiryEvaluator(registry(), undefined);
    expect(evaluator.evaluate([command()], [], 1e12)).toEqual({
      expired: [],
      nextDeadline: null,
    });
  });

  it('applies a type policy over the global one and reports the next deadline', () => {
    const evaluator = new ExpiryEvaluator(
      registry(),
      { maxAgeMs: 100, action: 'discard' },
      'lanes',
    );
    const short = command({ type: 'short', lane: 'a' });
    const fresh = command({ lane: 'b', createdAt: 50 });
    const evaluation = evaluator.evaluate([short, fresh], [], 20);
    expect(ids(evaluation)).toEqual([[short.id, 'discard']]);
    expect(evaluation.nextDeadline).toBe(150);
  });

  it('fails an expired command with followers and discards a run at the tail', () => {
    const evaluator = new ExpiryEvaluator(
      registry(),
      { maxAgeMs: 10, action: 'discard' },
      'lanes',
    );
    const a1 = command({ lane: 'a' });
    const a2 = command({ lane: 'a', createdAt: 100 });
    const b1 = command({ lane: 'b' });
    const b2 = command({ lane: 'b' });
    expect(ids(evaluator.evaluate([a1, a2, b1, b2], [], 20))).toEqual([
      [b2.id, 'discard'],
      [b1.id, 'discard'],
      [a1.id, 'fail'],
    ]);
  });

  it('treats global FIFO as one lane and skips sending and failed commands', () => {
    const evaluator = new ExpiryEvaluator(registry(), {
      maxAgeMs: 10,
      action: 'discard',
    });
    const sending = command({ lane: 'a' });
    const failed = command({ lane: 'b', status: 'failed' });
    const expired = command({ lane: 'c' });
    const last = command({ lane: 'd', createdAt: 100 });
    const evaluation = evaluator.evaluate(
      [sending, failed, expired, last],
      [sending.id],
      20,
    );
    expect(ids(evaluation)).toEqual([[expired.id, 'fail']]);
    expect(evaluation.nextDeadline).toBe(10);
  });

  it('rejects an invalid policy', () => {
    expect(() =>
      validateExpiry({ maxAgeMs: 0, action: 'discard' }, 'Expiry'),
    ).toThrow(RangeError);
    expect(() =>
      validateExpiry(
        { maxAgeMs: 1, action: 'drop' as unknown as 'discard' },
        'Expiry',
      ),
    ).toThrow('action');
  });
});
