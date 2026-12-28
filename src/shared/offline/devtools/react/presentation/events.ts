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
