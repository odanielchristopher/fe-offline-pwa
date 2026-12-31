import type { InspectionEvent } from '../../inspection-history';
import type { IconName } from '../icon-paths';

import { TONES } from './tones';

export const EVENTS: Record<
  InspectionEvent['action'],
  Readonly<{ label: string; icon: IconName; tone: string }>
> = {
  enqueued: { label: 'Enfileirado', icon: 'enqueued', tone: TONES.queued.text },
  compacted: {
    label: 'Compactado',
    icon: 'compacted',
    tone: TONES.queued.text,
  },
  edited: { label: 'Editado', icon: 'edited', tone: TONES.handler.text },
  dispatched: {
    label: 'Envio iniciado',
    icon: 'send',
    tone: TONES.sending.text,
  },
  completed: { label: 'Concluído', icon: 'ready', tone: TONES.ready.text },
  'retry-scheduled': {
    label: 'Nova tentativa agendada',
    icon: 'backoff',
    tone: TONES.backoff.text,
  },
  failed: { label: 'Falha terminal', icon: 'failed', tone: TONES.failed.text },
  reopened: { label: 'Reaberto', icon: 'reopened', tone: 'oq:text-mint' },
  migrated: { label: 'Migrado', icon: 'sync', tone: TONES.handler.text },
  expired: { label: 'Vencido', icon: 'clock', tone: TONES.backoff.text },
  retired: {
    label: 'Tipo aposentado',
    icon: 'discarded',
    tone: TONES.queued.text,
  },
  'server-id-assigned': {
    label: 'ID do servidor recebido',
    icon: 'ready',
    tone: TONES.ready.text,
  },
  discarded: {
    label: 'Descartado',
    icon: 'discarded',
    tone: TONES.queued.text,
  },
};

/** What the event is about: a command, or the entity of a record. */
export function eventTarget(event: InspectionEvent): string {
  return event.action === 'server-id-assigned'
    ? event.entity
    : `#${event.commandSequence} ${event.commandType}`;
}

/**
 * Lane, attempt, failure kind and change of ID under an event in the timeline,
 * or the two IDs of a record.
 */
export function eventMeta(
  event: InspectionEvent,
  order: 'fifo' | 'lanes',
): string {
  if (event.action === 'server-id-assigned') {
    return `${event.localId} → ${event.serverId}`;
  }
  const parts = [
    order === 'fifo' ? 'Fila global' : (event.lane ?? 'Faixa padrão'),
  ];
  if (event.action !== 'enqueued' && event.attempts > 0) {
    parts.push(`tentativa ${event.attempts}`);
  }
  if (event.failureKind) parts.push(event.failureKind);
  if (event.previousId) parts.push(`ID novo, antes ${event.previousId}`);
  return parts.join(' · ');
}
