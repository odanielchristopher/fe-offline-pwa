import type {
  InspectedCommand,
  InspectedLane,
} from '../../../engine/inspection';

import { until } from './format';

/** Data needed to describe one command in context. */
export type Entry = InspectedCommand &
  Readonly<{ label: string; isHead: boolean; blockerSequence?: number }>;

/** One line under the command in the list. */
export function reason(entry: Entry, now: number): string {
  const { command, eligibility, label } = entry;
  switch (eligibility.state) {
    case 'failed':
      if (command.lastError?.missing) {
        return `${label} · sem o ID de ${command.lastError.missing.entity} · requer ação`;
      }
      return `${label} · ${command.lastError?.kind ?? 'erro'} · requer ação`;
    case 'queued':
      return `${label} · atrás de #${entry.blockerSequence}`;
    case 'waiting-for-dependency':
      return `${label} · depende de #${entry.blockerSequence}`;
    case 'backoff':
      return `${label} · nova tentativa ${until(eligibility.nextAttemptAt, now)}`;
    case 'sending':
      return `${label} · tentativa ${command.attempts} em curso`;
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
    case 'waiting-for-dependency':
      return `#${sequence} depende de #${head.blockerSequence}${tail}`;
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

/** Counts shown above the lanes: "3 faixas · 1 bloqueada · 1 em nova tentativa". */
export function laneTotals(
  total: number,
  blocked: number,
  retrying: number,
): string {
  const parts = [`${total} ${total === 1 ? 'faixa' : 'faixas'}`];
  if (blocked)
    parts.push(`${blocked} ${blocked === 1 ? 'bloqueada' : 'bloqueadas'}`);
  if (retrying) parts.push(`${retrying} em nova tentativa`);
  return parts.join(' · ');
}
