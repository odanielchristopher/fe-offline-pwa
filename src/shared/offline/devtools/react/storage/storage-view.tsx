import type { Command } from '../../../commands/command';
import type { OfflineInspector } from '../../offline-inspector';
import { Icon } from '../icons';
import { DURABILITY } from '../presentation/format';
import { comparisonText } from '../presentation/storage-text';

import { StoredTable } from './stored-table';
import { useStorageViewController } from './use-storage-view-controller';

type Props = {
  inspector: OfflineInspector;
  commands: readonly Command[];
  order: 'fifo' | 'lanes';
};

/** Reads the stored collection and compares it with the queue in memory. */
export function StorageView({ inspector, commands, order }: Props) {
  const { data, readAt, reading, error, same, read } = useStorageViewController(
    { inspector, commands },
  );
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
          {comparisonText(same, count, readAt)}
        </div>
      )}

      {data && <StoredTable commands={data.commands} order={order} />}
      <p className="oq:text-xs oq:text-muted">
        Leitura direta da coleção, feita em série com as operações da fila.
        Payloads ficam na aba Fila, no detalhe de cada comando.
      </p>
    </div>
  );
}
