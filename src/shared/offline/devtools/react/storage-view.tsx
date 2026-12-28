import { useCallback, useEffect, useState } from 'react';

import type { Command } from '../../commands/command';
import type { StoredCommands } from '../../commands/command-queue';
import type { OfflineInspector } from '../offline-inspector';

import { Icon } from './icons';
import { DURABILITY, formatDateTime, formatTime } from './presentation/format';

type Props = {
  inspector: OfflineInspector;
  commands: readonly Command[];
  order: 'fifo' | 'lanes';
};

const fingerprint = (commands: readonly Command[]) =>
  JSON.stringify(
    commands.map(({ id, status, attempts, lane }) => [
      id,
      status,
      attempts,
      lane,
    ]),
  );

/** Reads the stored collection and compares it with the queue in memory. */
export function StorageView({ inspector, commands, order }: Props) {
  const [data, setData] = useState<StoredCommands>();
  const [readAt, setReadAt] = useState<number>();
  const [reading, setReading] = useState(true);
  const [error, setError] = useState<string>();

  const load = useCallback(
    () =>
      inspector.readStorage().then(
        (stored) => {
          setData(stored);
          setReadAt(Date.now());
          setError(undefined);
          setReading(false);
        },
        (failure: unknown) => {
          setError(
            failure instanceof Error ? failure.message : String(failure),
          );
          setReading(false);
        },
      ),
    [inspector],
  );

  useEffect(() => {
    void load();
  }, [load]);

  function read() {
    setReading(true);
    void load();
  }

  const same = data && fingerprint(data.commands) === fingerprint(commands);
  const count = data?.commands.length ?? 0;

  return (
    <div className="oq:flex oq:flex-1 oq:flex-col oq:gap-3.5 oq:overflow-auto oq:px-5 oq:py-[18px] oq:@max-[479px]:px-4">
      <div className="oq:flex oq:items-center oq:gap-3">
        <span className="oq:grid oq:size-[34px] oq:shrink-0 oq:place-items-center oq:rounded-[9px] oq:bg-mint/12 oq:text-mint">
          <Icon name="storage" size={17} />
        </span>
        <div className="oq:min-w-0">
          <div className="oq:font-semibold">
            Coleção{' '}
            <span className="oq:font-mono oq:text-xs oq:font-normal oq:text-muted">
              {data?.collection ?? '…'}
            </span>
          </div>
          <div className="oq:text-xs oq:text-muted">
            {data
              ? `Durabilidade ${DURABILITY[data.durability]}`
              : 'Lendo o armazenamento…'}
          </div>
        </div>
        <button
          type="button"
          disabled={reading}
          onClick={read}
          className="oq:ml-auto oq:flex oq:h-[34px] oq:shrink-0 oq:items-center oq:gap-2 oq:rounded-lg oq:border oq:border-line-strong oq:px-3 oq:pointer-coarse:h-11"
        >
          <Icon name="sync" spin={reading} />
          {reading ? 'Lendo…' : 'Ler novamente'}
        </button>
      </div>

      {error && (
        <p
          role="alert"
          className="oq:rounded-[9px] oq:bg-failed/10 oq:px-3 oq:py-2 oq:text-failed-soft"
        >
          Falha ao ler os registros. {error}
        </p>
      )}

      {data && readAt !== undefined && (
        <div
          role="status"
          aria-label="Comparação com a fila"
          className={`oq:flex oq:items-center oq:gap-2 oq:rounded-[9px] oq:px-3 oq:py-2 oq:text-[12.5px] ${same ? 'oq:bg-ready/8 oq:text-ready' : 'oq:bg-backoff/10 oq:text-backoff'}`}
        >
          <span className="oq:size-[7px] oq:shrink-0 oq:rounded-full oq:bg-current" />
          {same
            ? `${count} ${count === 1 ? 'registro lido' : 'registros lidos'} às ${formatTime(readAt)} · idênticos à fila em memória`
            : `A fila em memória mudou depois da leitura das ${formatTime(readAt)}. Leia de novo para comparar.`}
        </div>
      )}

      {data && (
        <div className="oq:overflow-x-auto oq:rounded-[10px] oq:border oq:border-line">
          <table className="oq:w-full oq:min-w-[520px] oq:border-collapse oq:text-[12.5px]">
            <thead>
              <tr className="oq:bg-surface oq:text-left oq:text-muted">
                {[
                  '#',
                  'Tipo',
                  'Faixa',
                  'Status gravado',
                  'Tentativas',
                  'Gravado em',
                ].map((title) => (
                  <th
                    key={title}
                    scope="col"
                    className="oq:border-b oq:border-[#222A35] oq:px-3 oq:py-2 oq:font-medium"
                  >
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.commands.map((command) => (
                <tr
                  key={command.id}
                  className="oq:border-b oq:border-[#222A35] oq:last:border-b-0"
                >
                  <td className="oq:px-3 oq:py-2 oq:font-mono oq:text-muted">
                    {command.sequence}
                  </td>
                  <td className="oq:px-3 oq:py-2 oq:font-mono">
                    {command.type}
                  </td>
                  <td
                    className={`oq:px-3 oq:py-2 oq:font-mono ${command.lane ? '' : 'oq:text-muted'}`}
                  >
                    {command.lane ?? (order === 'fifo' ? '—' : 'Faixa padrão')}
                  </td>
                  <td
                    className={`oq:px-3 oq:py-2 ${command.status === 'failed' ? 'oq:text-failed' : ''}`}
                  >
                    {command.status}
                  </td>
                  <td className="oq:px-3 oq:py-2">{command.attempts}</td>
                  <td className="oq:px-3 oq:py-2 oq:text-soft">
                    {formatDateTime(command.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="oq:text-xs oq:text-muted">
        Leitura direta da coleção, feita em série com as operações da fila.
        Payloads ficam na aba Fila, no detalhe de cada comando.
      </p>
    </div>
  );
}
