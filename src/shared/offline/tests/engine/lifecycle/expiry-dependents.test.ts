import { describe, expect, it } from 'vitest';

import type { Command } from '../../../commands/command';
import { CommandRegistry } from '../../../engine/command-registry';
import { ExpiryEvaluator } from '../../../engine/lifecycle/expiry-evaluator';

const site = (id: string) => ({ entity: 'site', id });

/** A command in a lane of its own. `old` ones expire with `discard`. */
function command(sequence: number, patch: Partial<Command> = {}): Command {
  return {
    id: `c${sequence}`,
    type: 'old',
    payload: null,
    status: 'pending',
    attempts: 0,
    createdAt: 0,
    sequence,
    lane: `lane-${sequence}`,
    ...patch,
  };
}
const on = (id: string, upTo: number) => ({ subjects: [site(id)], upTo });

const registry = new CommandRegistry(() => undefined);
registry.define({
  type: 'old',
  execute: () => undefined,
  expiry: { maxAgeMs: 1, action: 'discard' },
});
registry.define({ type: 'kept', execute: () => undefined });

const expired = (...commands: Command[]) =>
  new ExpiryEvaluator(registry, undefined, 'lanes')
    .evaluate(commands, [], 10)
    .expired.map(({ command: { id }, action }) => [id, action]);

describe('ExpiryEvaluator with dependents', () => {
  it('fails what a command that stays depends on', () => {
    expect(
      expired(
        command(1, { subject: site('1') }),
        command(2, { subject: site('2') }),
        command(3, { type: 'kept', dependsOn: on('1', 2) }),
      ),
    ).toEqual([
      ['c2', 'discard'],
      ['c1', 'fail'],
    ]);
  });

  it('discards a record together with every command that depended on it', () => {
    expect(
      expired(
        command(1, { subject: site('1') }),
        command(2, { dependsOn: on('1', 1) }),
        command(3, { dependsOn: on('1', 9) }),
      ),
    ).toEqual([
      ['c3', 'discard'],
      ['c2', 'discard'],
      ['c1', 'discard'],
    ]);
  });

  it('fails what an edited command before it in the queue depends on', () => {
    expect(
      expired(
        command(1, { type: 'kept', dependsOn: on('1', 2) }),
        command(2, { subject: site('1') }),
        command(3, { subject: site('1') }),
      ),
    ).toEqual([
      ['c3', 'discard'],
      ['c2', 'fail'],
    ]);
  });

  it('keeps the chain of a command that fails', () => {
    expect(
      expired(
        command(1, { subject: site('1') }),
        command(2, { subject: site('2'), dependsOn: on('1', 1) }),
        command(3, { type: 'kept', dependsOn: on('2', 2) }),
      ),
    ).toEqual([
      ['c2', 'fail'],
      ['c1', 'fail'],
    ]);
  });
});
