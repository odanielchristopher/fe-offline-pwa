import type {
  CommandEligibility,
  EngineInspection,
  InspectedCommand,
  InspectedLane,
} from '../../engine/inspection';
import type { StorageDurability } from '../../storage/offline-storage';
import type { InspectionEvent } from '../inspection-history';
import type { InspectionWarning } from '../warning-evaluator';

import type { IconName } from './icon-paths';

export type State = CommandEligibility['state'];

/** Visual tone. Class names are literal so Tailwind can find them. */
export type Tone = Readonly<{
  text: string;
  bg: string;
  border: string;
  dot: string;
}>;

const TONES = {
  ready: {
    text: 'oq:text-ready',
    bg: 'oq:bg-ready/12',
    border: 'oq:border-ready/35',
    dot: 'oq:bg-ready',
  },
  sending: {
    text: 'oq:text-sending',
    bg: 'oq:bg-sending/13',
    border: 'oq:border-sending/40',
    dot: 'oq:bg-sending',
  },
  backoff: {
    text: 'oq:text-backoff',
    bg: 'oq:bg-backoff/12',
    border: 'oq:border-backoff/35',
    dot: 'oq:bg-backoff',
  },
  failed: {
    text: 'oq:text-failed',
    bg: 'oq:bg-failed/12',
    border: 'oq:border-failed/40',
    dot: 'oq:bg-failed',
  },
  queued: {
    text: 'oq:text-queued',
    bg: 'oq:bg-queued/10',
    border: 'oq:border-queued/30',
    dot: 'oq:bg-queued',
  },
  handler: {
    text: 'oq:text-handler',
    bg: 'oq:bg-handler/13',
    border: 'oq:border-handler/40',
    dot: 'oq:bg-handler',
  },
  paused: {
    text: 'oq:text-paused',
    bg: 'oq:bg-paused/12',
    border: 'oq:border-paused/40',
    dot: 'oq:bg-paused',
  },
} as const satisfies Record<string, Tone>;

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
  'offline',
  'paused',
  'inactive',
  'ready',
  'queued',
];

export const isProblem = (state: State) =>
  state === 'failed' ||
  state === 'waiting-for-handler' ||
  state === 'waiting-for-lane' ||
  state === 'waiting-for-migration' ||
  state === 'backoff';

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

export const DURABILITY: Record<StorageDurability, string> = {
  memory: 'memória',
  session: 'sessão',
  persistent: 'persistente',
};

const time = new Intl.DateTimeFormat('pt-BR', { timeStyle: 'medium' });
const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'medium',
});

export const formatTime = (at: number) => time.format(at);
export const formatDateTime = (at: number) => dateTime.format(at);

/** "agora", "há 4 min", "há 2 h", "há 3 d". */
export function age(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 45) return 'agora';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `há ${hours} h` : `há ${Math.round(hours / 24)} d`;
}

/** "em 12 s", "em 3 min" or "agora". */
export function until(at: number, now: number): string {
  const seconds = Math.ceil((at - now) / 1000);
  if (seconds <= 0) return 'agora';
  return seconds < 90 ? `em ${seconds} s` : `em ${Math.ceil(seconds / 60)} min`;
}

export function laneLabel(
  lane: string | null,
  order: EngineInspection['order'],
) {
  if (order === 'fifo') return 'Fila global';
  return lane ?? 'Faixa padrão';
}

/** Data needed to describe one command in context. */
export type Entry = InspectedCommand &
  Readonly<{ label: string; isHead: boolean; blockerSequence?: number }>;

/** One line under the command in the list. */
export function reason(entry: Entry, now: number): string {
  const { command, eligibility, label } = entry;
  switch (eligibility.state) {
    case 'failed':
      return `${label} · ${command.lastError?.kind ?? 'erro'} · requer ação`;
    case 'queued':
      return `${label} · atrás de #${entry.blockerSequence}`;
    case 'backoff':
      return `${label} · nova tentativa ${until(eligibility.nextAttemptAt, now)}`;
    case 'sending':
      return `${label} · tentativa ${command.attempts + 1} em curso`;
    case 'waiting-for-handler':
      return eligibility.reason === 'newer-version'
        ? `${command.type} v${command.version} é mais novo que o código`
        : `${command.type} não foi registrado`;
    case 'waiting-for-lane':
      return `${command.type} aguarda a faixa da definição`;
    case 'waiting-for-migration':
      return `${command.type} v${command.version ?? 1} aguarda a migração`;
    case 'offline':
      return `${label} · aguardando a conexão`;
    case 'paused':
      return `${label} · aguardando o fim da pausa`;
    case 'inactive':
      return `${label} · o motor ainda não começou`;
    case 'ready':
      return `${label} · sai no próximo envio`;
  }
}

/** Headline and explanation for the detail: why this command has not left. */
export function explain(
  entry: Entry,
  inspection: EngineInspection,
  now: number,
): readonly [string, string] {
  const { command, eligibility } = entry;
  const where =
    inspection.order === 'fifo' ? 'A fila global' : `A faixa ${entry.label}`;
  switch (eligibility.state) {
    case 'failed':
      if (command.lastError?.kind === 'expired') {
        return [
          'Vencido antes do envio',
          'O comando passou da validade configurada com comandos atrás dele na faixa. Ele não pode ser reenviado: descarte-o para liberar os seguintes.',
        ];
      }
      return [
        'Parado por falha terminal',
        `A API rejeitou o comando como ${command.lastError?.kind ?? 'erro'}. Ele fica retido até ser reenviado ou descartado e, enquanto isso, segura os comandos que vêm atrás dele.`,
      ];
    case 'queued':
      return [
        'Aguardando o comando à frente',
        `${where} envia em ordem FIFO. Este comando só sai depois que #${entry.blockerSequence} terminar com sucesso ou for descartado.`,
      ];
    case 'backoff':
      return [
        'Esperando a próxima tentativa',
        `A tentativa ${command.attempts} falhou com erro ${command.lastError?.kind ?? 'transitório'}. O motor tenta de novo ${until(eligibility.nextAttemptAt, now)}.`,
      ];
    case 'sending':
      return [
        'Em envio agora',
        'O transporte está executando este comando. O resultado chega como evento completed, retryScheduled ou failed.',
      ];
    case 'waiting-for-handler':
      return eligibility.reason === 'newer-version'
        ? [
            'Versão mais nova que o código',
            `O comando foi gravado na versão ${command.version} de ${command.type}, mais nova que a declarada no código em execução. Isso acontece depois de voltar a uma versão anterior do app. Ele continua gravado e sai quando uma versão compatível do tipo for declarada.`,
          ]
        : [
            'Nenhum handler registrado',
            `Nenhuma definição foi registrada para ${command.type}. O comando continua gravado e sai quando engine.define() registrar esse tipo.`,
          ];
    case 'waiting-for-lane':
      return [
        'Aguardando a faixa',
        'A definição declara uma faixa, mas ela ainda não foi atribuída a este comando gravado antes do registro.',
      ];
    case 'waiting-for-migration':
      return [
        'Aguardando a migração',
        `O comando foi gravado na versão ${command.version ?? 1} de ${command.type}. O motor está convertendo o payload para a versão declarada antes de enviá-lo.`,
      ];
    case 'offline':
      return [
        'Sem conexão',
        'O comando estaria pronto, mas o monitor de conectividade informa offline. Ele sai quando a conexão voltar.',
      ];
    case 'paused':
      return [
        'Envios pausados',
        'O comando estaria pronto, mas a pausa do DevTools segura novos envios. A conexão real não foi alterada.',
      ];
    case 'inactive':
      return [
        'Motor inativo',
        'O motor ainda não restaurou a fila ou já foi descartado. Nenhum envio começa neste estado.',
      ];
    case 'ready':
      return [
        'Pronto para sair',
        inspection.mode === 'manual'
          ? 'Nada bloqueia este comando. No modo manual, ele sai no próximo “Sincronizar agora”.'
          : 'Nada bloqueia este comando. O motor automático o envia na próxima passada.',
      ];
  }
}

/** One line under the lane name. */
export function laneSummary(
  lane: InspectedLane,
  head: Entry,
  now: number,
): string {
  const behind = lane.commandIds.length - 1;
  const tail = behind ? ` · ${behind} atrás` : '';
  const sequence = head.command.sequence;
  switch (head.eligibility.state) {
    case 'failed':
      return `Bloqueada por #${sequence} · ${head.command.lastError?.kind ?? 'erro'}${tail}`;
    case 'waiting-for-handler':
      return head.eligibility.reason === 'newer-version'
        ? `Bloqueada: ${head.command.type} v${head.command.version} é mais novo que o código${tail}`
        : `Bloqueada: ${head.command.type} sem handler${tail}`;
    case 'waiting-for-lane':
      return `#${sequence} aguarda a faixa${tail}`;
    case 'waiting-for-migration':
      return `#${sequence} aguarda a migração${tail}`;
    case 'backoff':
      return `Nova tentativa de #${sequence} ${until(head.eligibility.nextAttemptAt, now)}${tail}`;
    case 'sending':
      return `Enviando #${sequence}${tail}`;
    case 'offline':
      return `Sem conexão · #${sequence} na frente${tail}`;
    case 'paused':
      return `Pausada · #${sequence} na frente${tail}`;
    case 'inactive':
      return `Motor inativo · #${sequence} na frente${tail}`;
    default:
      return `Pronta · #${sequence} sai no próximo envio${tail}`;
  }
}

/** Title, text and fix for a warning. */
export function describeWarning(
  warning: InspectionWarning,
  inspection: EngineInspection,
  sequenceOf: (id: string) => number | undefined,
): Readonly<{
  title: string;
  text: string;
  fix: string;
  icon: IconName;
  tone: Tone;
  target?: string;
}> {
  const ref = (id: string) => `#${sequenceOf(id) ?? id.slice(0, 8)}`;
  switch (warning.type) {
    case 'blocked-lane': {
      const lane = inspection.lanes.find(
        ({ headId }) => headId === warning.blockerId,
      );
      const behind = (lane?.commandIds.slice(1) ?? []).map(ref);
      const where =
        inspection.order === 'fifo'
          ? 'Fila global'
          : `Faixa ${laneLabel(warning.lane, inspection.order)}`;
      return {
        title: `${where} bloqueada`,
        text: `${ref(warning.blockerId)} parou e segura ${behind.join(', ')} atrás dele.`,
        fix: `corrija a causa e reenvie ${ref(warning.blockerId)}, ou descarte-o para liberar ${inspection.order === 'fifo' ? 'a fila' : 'a faixa'}.`,
        icon: 'warn',
        tone: TONES.failed,
        target: warning.blockerId,
      };
    }
    case 'unknown-handler':
      return {
        title: 'Handler ausente',
        text: `${ref(warning.commandId)} foi gravado, mas nenhum engine.define() registrou o tipo dele nesta sessão.`,
        fix: 'importe o módulo que declara a operação antes de restore(), ou descarte comandos de um tipo que deixou de existir.',
        icon: 'handler',
        tone: TONES.handler,
        target: warning.commandId,
      };
    case 'stale-command':
      return {
        title: 'Comando antigo na fila',
        text: `${ref(warning.commandId)} passou da idade configurada sem ser enviado.`,
        fix: 'verifique o que o impede de sair ou descarte-o se a escrita não faz mais sentido.',
        icon: 'clock',
        tone: TONES.backoff,
        target: warning.commandId,
      };
    case 'insufficient-durability':
      return {
        title: 'Durabilidade abaixo do mínimo',
        text: `O armazenamento guarda em ${DURABILITY[warning.actual]}, mas o mínimo configurado é ${DURABILITY[warning.minimum]}.`,
        fix: 'use um armazenamento com a durabilidade exigida, como IndexedDbStorage.',
        icon: 'storage',
        tone: TONES.backoff,
      };
  }
}

/** Colors JSON tokens for the payload view. */
export function jsonLines(value: unknown) {
  const text = JSON.stringify(value, null, 2) ?? 'undefined';
  return text.split('\n').map((line) => {
    const match = line.match(/^(\s*)"([^"]+)": (.*?)(,?)$/);
    if (!match) return [{ text: line, className: 'oq:text-muted' }];
    const value = match[3];
    return [
      { text: match[1], className: '' },
      { text: `"${match[2]}"`, className: 'oq:text-mint' },
      { text: ': ', className: 'oq:text-muted' },
      {
        text: value,
        className: value.startsWith('"')
          ? 'oq:text-[#F5C2E7]'
          : /^(true|false|null)$/.test(value)
            ? 'oq:text-paused'
            : 'oq:text-[#93C5FD]',
      },
      { text: match[4], className: 'oq:text-muted' },
    ];
  });
}
