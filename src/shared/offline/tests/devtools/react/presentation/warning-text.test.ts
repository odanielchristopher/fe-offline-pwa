import { describe, expect, it } from 'vitest';

import { describeWarning } from '../../../../devtools/react/presentation/warning-text';
import type { EngineInspection } from '../../../../engine/inspection';
import { entry } from '../fixtures';

const SEQUENCES: Record<string, number> = { head: 1, second: 2, third: 3 };
const sequenceOf = (id: string) => SEQUENCES[id];

function inspection(order: EngineInspection['order']): EngineInspection {
  return {
    order,
    mode: 'manual',
    connectivity: 'online',
    paused: false,
    isSyncing: false,
    commands: [],
    lanes: [
      {
        lane: order === 'fifo' ? null : 'users',
        headId: 'head',
        commandIds: ['head', 'second', 'third'],
        state: 'failed',
      },
    ],
  };
}

describe('describeWarning', () => {
  it('names the blocked lane and the commands behind its head', () => {
    const text = describeWarning(
      { type: 'blocked-lane', lane: 'users', blockerId: 'head' },
      inspection('lanes'),
      sequenceOf,
    );

    expect(text.title).toBe('Faixa users bloqueada');
    expect(text.text).toBe('#1 parou e segura #2, #3 atrás dele.');
    expect(text.fix).toContain('para liberar a faixa.');
    expect(text.target).toBe('head');
    expect(text.targetLabel).toBe('#1');
  });

  it.each([
    ['dependency', 'edite #1 pela aplicação'],
    ['expired', 'edite #1 pela aplicação'],
    ['validation', 'corrija a causa e reenvie #1'],
  ] as const)('suggests what the engine accepts for %s', (kind, remedy) => {
    const head = entry(1, 'failed', {
      id: 'head',
      lastError: { name: 'Error', message: '', kind },
    });
    const { fix } = describeWarning(
      { type: 'blocked-lane', lane: 'users', blockerId: 'head' },
      { ...inspection('lanes'), commands: [head] },
      sequenceOf,
    );

    expect(fix).toBe(`${remedy}, ou descarte-o para liberar a faixa.`);
  });

  it('speaks of the global queue in FIFO order', () => {
    const text = describeWarning(
      { type: 'blocked-lane', lane: null, blockerId: 'head' },
      inspection('fifo'),
      sequenceOf,
    );

    expect(text.title).toBe('Fila global bloqueada');
    expect(text.fix).toContain('para liberar a fila.');
  });

  it('falls back to the start of the ID without a sequence', () => {
    const text = describeWarning(
      { type: 'stale-command', commandId: '0123456789abcdef' },
      inspection('lanes'),
      () => undefined,
    );

    expect(text.text).toMatch(/^#01234567 passou/);
    expect(text.targetLabel).toBe('#01234567');
  });

  it('describes durability with the storage labels', () => {
    const text = describeWarning(
      {
        type: 'insufficient-durability',
        actual: 'memory',
        minimum: 'persistent',
      },
      inspection('lanes'),
      sequenceOf,
    );

    expect(text.text).toBe(
      'O armazenamento guarda em memória, mas o mínimo configurado é persistente.',
    );
    expect(text.target).toBeUndefined();
    expect(text.targetLabel).toBeUndefined();
  });
});
