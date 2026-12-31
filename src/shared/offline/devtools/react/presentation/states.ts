import type { CommandEligibility } from '../../../engine/inspection';
import type { IconName } from '../icon-paths';

import { TONES, type Tone } from './tones';

export type State = CommandEligibility['state'];

/** How each eligibility state is shown. */
export const STATES: Record<
  State,
  Readonly<{ label: string; short: string; icon: IconName; tone: Tone }>
> = {
  failed: {
    label: 'Falha terminal',
    short: 'Falhas',
    icon: 'failed',
    tone: TONES.failed,
  },
  'waiting-for-handler': {
    label: 'Sem handler',
    short: 'Sem handler',
    icon: 'handler',
    tone: TONES.handler,
  },
  'waiting-for-lane': {
    label: 'Aguardando a faixa',
    short: 'Sem faixa',
    icon: 'handler',
    tone: TONES.handler,
  },
  'waiting-for-migration': {
    label: 'Aguardando a migração',
    short: 'Migrando',
    icon: 'handler',
    tone: TONES.handler,
  },
  backoff: {
    label: 'Nova tentativa agendada',
    short: 'Nova tentativa',
    icon: 'backoff',
    tone: TONES.backoff,
  },
  sending: {
    label: 'Enviando',
    short: 'Enviando',
    icon: 'sending',
    tone: TONES.sending,
  },
  'waiting-for-dependency': {
    label: 'Aguardando dependência',
    short: 'Dependência',
    icon: 'queued',
    tone: TONES.queued,
  },
  offline: {
    label: 'Sem conexão',
    short: 'Sem conexão',
    icon: 'offline',
    tone: TONES.paused,
  },
  paused: {
    label: 'Envios pausados',
    short: 'Pausados',
    icon: 'paused',
    tone: TONES.paused,
  },
  inactive: {
    label: 'Motor inativo',
    short: 'Inativos',
    icon: 'inactive',
    tone: TONES.queued,
  },
  ready: {
    label: 'Pronto para envio',
    short: 'Prontos',
    icon: 'ready',
    tone: TONES.ready,
  },
  queued: {
    label: 'Na fila da faixa',
    short: 'Na fila',
    icon: 'queued',
    tone: TONES.queued,
  },
};

/** Most severe first: the order of lanes and of the state filters. */
export const SEVERITY: readonly State[] = [
  'failed',
  'waiting-for-handler',
  'waiting-for-lane',
  'waiting-for-migration',
  'backoff',
  'sending',
  'waiting-for-dependency',
  'offline',
  'paused',
  'inactive',
  'ready',
  'queued',
];

/** The lane cannot advance until someone acts or a type is declared. */
export const isBlocked = (state: State) =>
  state === 'failed' ||
  state === 'waiting-for-handler' ||
  state === 'waiting-for-lane' ||
  state === 'waiting-for-migration';

/** Blocked or retrying: what "Só com problema" keeps. */
export const isProblem = (state: State) =>
  isBlocked(state) || state === 'backoff';
