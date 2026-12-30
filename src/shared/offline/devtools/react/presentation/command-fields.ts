import type { EngineInspection } from '../../../engine/inspection';

import type { Entry } from './command-reason';
import { age, formatDateTime, until } from './format';

/** Label, value and whether the value is code, set in monospace. */
export type CommandField = readonly [string, string, boolean?];

/** Fields of the detail: subject, lane, position, age, attempts and next try. */
export function commandFields(
  entry: Entry,
  inspection: EngineInspection,
  now: number,
): readonly CommandField[] {
  const { command, eligibility } = entry;
  const { subject } = command;
  const fields: CommandField[] = [
    ...(subject
      ? [['Assunto', `${subject.entity} · ${subject.id}`, true] as const]
      : []),
    ['Faixa', entry.label, inspection.order === 'lanes' && entry.lane !== null],
    [
      'Posição na faixa',
      entry.isHead
        ? 'Cabeça (próximo a sair)'
        : `Atrás de #${entry.blockerSequence}`,
    ],
    [
      // An edit or a merged write renews it, so it is not the first enqueue.
      'Gravado em',
      `${formatDateTime(command.createdAt)} (${age(command.createdAt, now)})`,
    ],
    [
      'Tentativas',
      eligibility.state === 'sending'
        ? `${command.attempts} em curso`
        : String(command.attempts),
    ],
  ];
  if (eligibility.state === 'backoff') {
    fields.push([
      'Próxima tentativa',
      `${until(eligibility.nextAttemptAt, now)} · ${formatDateTime(eligibility.nextAttemptAt)}`,
    ]);
  }
  return fields;
}
