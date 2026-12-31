import { describe, expect, it } from 'vitest';

import { commandFields } from '../../../../devtools/react/presentation/command-fields';
import type { EngineInspection } from '../../../../engine/inspection';
import { entry } from '../fixtures';

function inspection(order: EngineInspection['order']): EngineInspection {
  return {
    order,
    mode: 'manual',
    connectivity: 'online',
    paused: false,
    isSyncing: false,
    commands: [],
    lanes: [],
  };
}

const field = (fields: ReturnType<typeof commandFields>, label: string) =>
  fields.find(([name]) => name === label);

describe('commandFields', () => {
  it('describes the head and its attempts', () => {
    const fields = commandFields(
      entry(1, 'failed', { attempts: 2 }),
      inspection('lanes'),
      0,
    );

    expect(field(fields, 'Posição na faixa')?.[1]).toBe(
      'Cabeça (próximo a sair)',
    );
    expect(field(fields, 'Tentativas')?.[1]).toBe('2');
    expect(field(fields, 'Próxima tentativa')).toBeUndefined();
  });

  it('names the command ahead of a follower', () => {
    const fields = commandFields(entry(2, 'queued'), inspection('lanes'), 0);

    expect(field(fields, 'Posição na faixa')?.[1]).toBe('Atrás de #1');
  });

  it('counts the attempt in progress while sending', () => {
    const fields = commandFields(
      entry(1, 'sending', { attempts: 1 }),
      inspection('lanes'),
      0,
    );

    expect(field(fields, 'Tentativas')?.[1]).toBe('1 em curso');
  });

  it('adds the next attempt only in backoff', () => {
    const fields = commandFields(entry(1, 'backoff'), inspection('lanes'), 0);

    expect(field(fields, 'Próxima tentativa')?.[1]).toMatch(/^em 30 s · /);
  });

  it('shows the subject only when the command has one', () => {
    const subject = { entity: 'user', id: '7' };
    const fields = commandFields(
      entry(1, 'ready', { subject }),
      inspection('fifo'),
      0,
    );
    const without = commandFields(entry(1, 'ready'), inspection('fifo'), 0);

    expect(field(fields, 'Assunto')).toEqual(['Assunto', 'user · 7', true]);
    expect(field(without, 'Assunto')).toBeUndefined();
  });

  it('sets a named lane in monospace only when lanes are in use', () => {
    const named = commandFields(entry(1, 'ready'), inspection('lanes'), 0);
    const fifo = commandFields(entry(1, 'ready'), inspection('fifo'), 0);
    const defaultLane = commandFields(
      entry(1, 'ready', {}, null),
      inspection('lanes'),
      0,
    );

    expect(field(named, 'Faixa')?.[2]).toBe(true);
    expect(field(fifo, 'Faixa')?.[2]).toBe(false);
    expect(field(defaultLane, 'Faixa')?.[2]).toBe(false);
  });

  it('lists the records it depends on', () => {
    const dependsOn = [
      { entity: 'site', id: 'tmp-1', upTo: 3 },
      { entity: 'user', id: '7', upTo: 3 },
    ];
    const fields = commandFields(
      entry(4, 'waiting-for-dependency', { dependsOn }),
      inspection('lanes'),
      0,
    );

    expect(field(fields, 'Depende de')?.[1]).toBe('site · tmp-1, user · 7');
  });
});
