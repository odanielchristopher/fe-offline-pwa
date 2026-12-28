import { useState } from 'react';

import { Empty } from './common/empty';
import { Icon } from './icons';
import type { LaneView } from './model';
import { reason, type Entry } from './presentation/command-reason';
import { age } from './presentation/format';
import { SEVERITY, STATES, type State } from './presentation/states';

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
  const [filter, setFilter] = useState<State | 'all'>('all');
  const scoped = lane ? lane.entries : entries;
  const counts = new Map<State, number>();
  for (const { eligibility } of scoped) {
    counts.set(eligibility.state, (counts.get(eligibility.state) ?? 0) + 1);
  }
  const active = filter !== 'all' && !counts.has(filter) ? 'all' : filter;
  const rows = scoped.filter(
    ({ eligibility }) => active === 'all' || eligibility.state === active,
  );
  const filters = [
    {
      key: 'all' as const,
      label: 'Todos',
      count: scoped.length,
      dot: 'oq:bg-mint',
    },
    ...SEVERITY.filter((state) => counts.has(state)).map((state) => ({
      key: state,
      label: STATES[state].short,
      count: counts.get(state)!,
      dot: STATES[state].tone.dot,
    })),
  ];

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
            onClick={() => setFilter(item.key)}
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
          {rows.map((entry) => {
            const state = STATES[entry.eligibility.state];
            const selected = entry.command.id === selectedId;
            return (
              <li key={entry.command.id}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelect(entry.command.id)}
                  className={`oq:grid oq:w-full oq:grid-cols-[30px_minmax(0,1fr)_auto] oq:items-center oq:gap-x-2.5 oq:gap-y-0.5 oq:rounded-[9px] oq:border oq:px-2.5 oq:py-2 oq:text-left ${selected ? 'oq:border-line-focus oq:bg-raised' : 'oq:border-transparent'}`}
                >
                  <span
                    className={`oq:row-span-2 oq:grid oq:size-[30px] oq:place-items-center oq:rounded-lg ${state.tone.bg} ${state.tone.text}`}
                  >
                    <Icon
                      name={state.icon}
                      size={15}
                      spin={entry.eligibility.state === 'sending'}
                    />
                  </span>
                  <span className="oq:flex oq:min-w-0 oq:items-baseline oq:gap-2 oq:font-mono oq:text-[12.5px]">
                    <span className="oq:text-muted">
                      #{entry.command.sequence}
                    </span>
                    <span className="oq:truncate">{entry.command.type}</span>
                  </span>
                  <span className="oq:text-[11.5px] oq:text-muted">
                    {age(entry.command.createdAt, now)}
                  </span>
                  <span
                    className={`oq:col-span-2 oq:col-start-2 oq:truncate oq:text-xs ${entry.eligibility.state === 'failed' ? 'oq:text-failed-soft' : 'oq:text-muted'}`}
                  >
                    {reason(entry, now)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
