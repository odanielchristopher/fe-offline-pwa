import { describe, expect, it } from 'vitest';

import type { Command } from '../../commands/command';
import { WarningEvaluator } from '../../devtools/warning-evaluator';
import type {
  EngineInspection,
  InspectedCommand,
} from '../../engine/inspection';

const entry = (
  id: string,
  state: InspectedCommand['eligibility']['state'],
  patch: Partial<Command> = {},
): InspectedCommand => ({
  command: {
    id,
    type: 'save',
    payload: null,
    status: state === 'failed' ? 'failed' : 'pending',
    attempts: 0,
    createdAt: 0,
    sequence: 1,
    ...patch,
  },
  lane: 'a',
  hasHandler: state !== 'waiting-for-handler',
  eligibility:
    state === 'queued' || state === 'waiting-for-dependency'
      ? { state, blockerId: 'head' }
      : state === 'backoff'
        ? { state, nextAttemptAt: 1 }
        : state === 'waiting-for-handler'
          ? { state, reason: 'missing-type' }
          : { state },
});

function inspection(commands: InspectedCommand[]): EngineInspection {
  return {
    order: 'lanes',
    mode: 'manual',
    connectivity: 'online',
    paused: false,
    isSyncing: false,
    commands,
    lanes: commands.length
      ? [
          {
            lane: 'a',
            headId: commands[0].command.id,
            commandIds: commands.map(({ command }) => command.id),
            state: commands[0].eligibility.state,
          },
        ]
      : [],
  };
}

describe('WarningEvaluator', () => {
  it('flags a blocked lane only when the head has followers', () => {
    const evaluator = new WarningEvaluator({ staleAfterMs: 100 });
    expect(
      evaluator.evaluate(inspection([entry('head', 'failed')]), 'persistent', 0)
        .warnings,
    ).toEqual([]);
    expect(
      evaluator.evaluate(
        inspection([entry('head', 'failed'), entry('next', 'queued')]),
        'persistent',
        0,
      ).warnings,
    ).toEqual([{ type: 'blocked-lane', lane: 'a', blockerId: 'head' }]);
  });

  it('reports unknown handlers, stale commands and the next check', () => {
    const evaluator = new WarningEvaluator({ staleAfterMs: 100 });
    const result = evaluator.evaluate(
      inspection([
        entry('old', 'waiting-for-handler', { createdAt: 0 }),
        entry('new', 'queued', { createdAt: 80 }),
      ]),
      'persistent',
      120,
    );
    expect(result.warnings).toEqual([
      { type: 'unknown-handler', commandId: 'old' },
      { type: 'blocked-lane', lane: 'a', blockerId: 'old' },
      { type: 'stale-command', commandId: 'old' },
    ]);
    expect(result.nextCheckAt).toBe(180);
  });

  it('compares durability with the minimum and validates the age', () => {
    const evaluator = new WarningEvaluator({
      staleAfterMs: 1,
      minimumDurability: 'session',
    });
    expect(evaluator.evaluate(inspection([]), 'memory', 0)).toEqual({
      warnings: [
        {
          type: 'insufficient-durability',
          actual: 'memory',
          minimum: 'session',
        },
      ],
      nextCheckAt: null,
    });
    expect(() => new WarningEvaluator({ staleAfterMs: 0 })).toThrow(RangeError);
  });
});
