import type { EngineInspection } from '../../../engine/inspection';
import type { InspectionWarning } from '../../warning-evaluator';
import type { IconName } from '../icon-paths';

import { DURABILITY, laneLabel } from './format';
import { TONES, type Tone } from './tones';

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
  /** How the target is named on its button, such as `#3`. */
  targetLabel?: string;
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
      const kind = inspection.commands.find(
        ({ command }) => command.id === warning.blockerId,
      )?.command.lastError?.kind;
      // The engine refuses to retry these two, but accepts an edit.
      const remedy =
        kind === 'dependency' || kind === 'expired'
          ? `edite ${ref(warning.blockerId)} pela aplicação`
          : `corrija a causa e reenvie ${ref(warning.blockerId)}`;
      return {
        title: `${where} bloqueada`,
        text: `${ref(warning.blockerId)} parou e segura ${behind.join(', ')} atrás dele.`,
        fix: `${remedy}, ou descarte-o para liberar ${inspection.order === 'fifo' ? 'a fila' : 'a faixa'}.`,
        icon: 'warn',
        tone: TONES.failed,
        target: warning.blockerId,
        targetLabel: ref(warning.blockerId),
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
        targetLabel: ref(warning.commandId),
      };
    case 'stale-command':
      return {
        title: 'Comando antigo na fila',
        text: `${ref(warning.commandId)} passou da idade configurada sem ser enviado.`,
        fix: 'verifique o que o impede de sair ou descarte-o se a escrita não faz mais sentido.',
        icon: 'clock',
        tone: TONES.backoff,
        target: warning.commandId,
        targetLabel: ref(warning.commandId),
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
