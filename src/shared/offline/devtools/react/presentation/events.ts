import type { InspectionEvent } from '../../inspection-history';
import type { IconName } from '../icon-paths';

import { TONES } from './tones';

export const EVENTS: Record<
  InspectionEvent['action'],
  Readonly<{ label: string; icon: IconName; tone: string }>
> = {
  enqueued: { label: 'Enfileirado', icon: 'enqueued', tone: TONES.queued.text },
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
  discarded: {
    label: 'Descartado',
    icon: 'discarded',
    tone: TONES.queued.text,
  },
};

/** Lane, attempt and failure kind under an event in the timeline. */
export function eventMeta(event: InspectionEvent, order: 'fifo' | 'lanes') {
  const parts = [
    order === 'fifo' ? 'Fila global' : (event.lane ?? 'Faixa padrão'),
  ];
  if (event.action !== 'enqueued' && event.attempts > 0) {
    parts.push(`tentativa ${event.attempts}`);
  }
  if (event.failureKind) parts.push(event.failureKind);
  return parts.join(' · ');
}
