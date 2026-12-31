import { describe, expect, it } from 'vitest';

import type { CommandTransition } from '../../../../devtools/inspection-history';
import {
  eventMeta,
  eventTarget,
} from '../../../../devtools/react/presentation/events';

const event = (patch: Partial<CommandTransition> = {}): CommandTransition => ({
  sequence: 1,
  at: 0,
  action: 'failed',
  commandId: 'a',
  commandSequence: 1,
  commandType: 'save',
  lane: 'user:7',
  attempts: 2,
  ...patch,
});

describe('eventMeta', () => {
  it('names the lane, the attempt and the failure kind', () => {
    expect(eventMeta(event({ failureKind: 'conflict' }), 'lanes')).toBe(
      'user:7 · tentativa 2 · conflict',
    );
  });

  it('names the global queue in FIFO order and the default lane', () => {
    expect(eventMeta(event(), 'fifo')).toBe('Fila global · tentativa 2');
    expect(eventMeta(event({ lane: null }), 'lanes')).toBe(
      'Faixa padrão · tentativa 2',
    );
  });

  it('tells when an edit gave the command a new ID', () => {
    const edited = event({ action: 'edited', attempts: 0 });
    expect(eventMeta({ ...edited, previousId: 'b' }, 'lanes')).toBe(
      'user:7 · ID novo, antes b',
    );
    expect(eventMeta(edited, 'lanes')).toBe('user:7');
  });

  it('leaves the attempt out of an enqueue and of a first attempt', () => {
    expect(eventMeta(event({ action: 'enqueued' }), 'lanes')).toBe('user:7');
    expect(eventMeta(event({ attempts: 0 }), 'lanes')).toBe('user:7');
  });

  it('shows both IDs of a record, under its entity', () => {
    const assigned = {
      sequence: 1,
      at: 0,
      action: 'server-id-assigned',
      entity: 'site',
      localId: 'tmp-1',
      serverId: '42',
    } as const;
    expect(eventTarget(assigned)).toBe('site');
    expect(eventMeta(assigned, 'lanes')).toBe('tmp-1 → 42');
    expect(eventTarget(event())).toBe('#1 save');
  });
});
