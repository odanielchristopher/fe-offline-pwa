import { Empty } from '../common/empty';
import { Icon } from '../icons';
import type { LaneView } from '../model';
import type { Entry } from '../presentation/command-reason';
import { STATES } from '../presentation/states';

import { CommandRow } from './command-row';
import { useCommandListController } from './use-command-list-controller';

type Props = {
  entries: readonly Entry[];
  lane?: LaneView;
  selectedId?: string;
  now: number;
  onSelect: (id: string) => void;
  onClearLane: () => void;
};

/** Every command in send order, filterable by state and by one lane. */
export function CommandList({
  entries,
  lane,
  selectedId,
  now,
  onSelect,
  onClearLane,
}: Props) {
  const { active, rows, options, choose } = useCommandListController({
    entries,
    lane,
  });
  const filters = options.map(({ key, count }) => ({
    key,
    count,
    label: key === 'all' ? 'Todos' : STATES[key].short,
    dot: key === 'all' ? 'oq:bg-mint' : STATES[key].tone.dot,
  }));

  return (
    <div className="oq:flex oq:min-h-0 oq:flex-1 oq:flex-col">
      <div
        role="group"
        aria-label="Filtrar por estado"
        className="oq:flex oq:flex-wrap oq:gap-1.5 oq:border-b oq:border-line-soft oq:px-3.5 oq:pt-2.5 oq:pb-3"
      >
        {lane && (
          <button
            type="button"
            onClick={onClearLane}
            aria-label={`Remover filtro da faixa ${lane.label}`}
            className="oq:flex oq:h-7 oq:items-center oq:gap-1.5 oq:rounded-full oq:border oq:border-mint oq:bg-mint/10 oq:pr-2 oq:pl-2.5 oq:text-xs oq:pointer-coarse:h-11"
          >
            Faixa: <span className="oq:font-mono">{lane.label}</span>
            <Icon name="close" size={12} stroke={2.4} />
          </button>
        )}
        {filters.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={active === item.key}
            onClick={() => choose(item.key)}
            className={`oq:flex oq:h-7 oq:items-center oq:gap-1.5 oq:rounded-full oq:border oq:px-2.5 oq:text-xs oq:pointer-coarse:h-11 ${active === item.key ? 'oq:border-mint oq:bg-mint/10 oq:text-text' : 'oq:border-line-strong oq:text-soft'}`}
          >
            <span className={`oq:size-[7px] oq:rounded-full ${item.dot}`} />
            {item.label} <span className="oq:text-muted">{item.count}</span>
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <Empty title="Fila vazia">
          Nenhum comando pendente. Escritas feitas pela aplicação aparecem aqui
          assim que são gravadas.
        </Empty>
      ) : (
        <ul
          aria-label="Comandos"
          className="oq:flex oq:min-h-0 oq:flex-1 oq:flex-col oq:gap-1 oq:overflow-auto oq:p-2"
        >
          {rows.map((entry) => (
            <CommandRow
              key={entry.command.id}
              entry={entry}
              selected={entry.command.id === selectedId}
              now={now}
              onSelect={onSelect}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
