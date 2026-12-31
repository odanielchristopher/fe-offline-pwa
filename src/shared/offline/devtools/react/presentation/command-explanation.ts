import type { EngineInspection } from '../../../engine/inspection';

import type { Entry } from './command-reason';
import { recordLabel, until } from './format';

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
          'O comando passou da validade configurada com comandos atrás dele na faixa. Ele não pode ser reenviado: a aplicação pode editá-lo, o que renova a validade, ou você pode descartá-lo para liberar os seguintes.',
        ];
      }
      if (command.lastError?.kind === 'dependency') {
        return [
          'Sem o ID de outro registro',
          `O comando cita ${command.lastError.missing ? recordLabel(command.lastError.missing) : 'um registro'}, cujo ID do servidor não vai chegar: o comando que o traria saiu da fila sem ele. A aplicação pode editar este comando para citar outro registro, ou você pode descartá-lo.`,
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
    case 'waiting-for-dependency':
      return [
        'Aguardando outro registro',
        `Este comando depende de um registro com escritas na fila. Ele sai depois que #${entry.blockerSequence} e as outras escritas anteriores desse registro forem enviadas ou descartadas.`,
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
        'A definição declara uma faixa ou dependências, que ainda não foram atribuídas a este comando gravado antes do registro.',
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
