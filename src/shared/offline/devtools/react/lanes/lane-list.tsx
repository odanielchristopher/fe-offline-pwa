import { Empty } from '../common/empty';
import { Icon } from '../icons';
import type { LaneView } from '../model';

import { LaneCard } from './lane-card';
import { useLaneListController } from './use-lane-list-controller';

type Props = {
  lanes: readonly LaneView[];
  order: 'fifo' | 'lanes';
  selectedId?: string;
  now: number;
  onSelect: (id: string) => void;
  onOpenLane: (key: string) => void;
};

/** One card per lane, most severe first, with its send order. */
export function LaneList({
  lanes,
  order,
  selectedId,
  now,
  onSelect,
  onOpenLane,
}: Props) {
  const {
    fifo,
    query,
    setQuery,
    problemsOnly,
    toggleProblemsOnly,
    showHealthy,
    toggleHealthy,
    clearFilters,
    overview: { search, visible, cards, healthy },
    totals,
  } = useLaneListController({ lanes, order });
  const grouped = healthy.length > 0;

  const card = (view: LaneView) => (
    <LaneCard
      key={view.key}
      view={view}
      selectedId={selectedId}
      now={now}
      onSelect={onSelect}
      onOpenLane={onOpenLane}
    />
  );

  return (
    <div className="oq:flex oq:min-h-0 oq:flex-1 oq:flex-col">
      {!fifo && (
        <div className="oq:flex oq:flex-col oq:gap-2 oq:border-b oq:border-line-soft oq:px-3.5 oq:pt-2.5 oq:pb-3">
          <label className="oq:flex oq:h-[34px] oq:items-center oq:gap-2 oq:rounded-lg oq:border oq:border-line-strong oq:bg-well oq:px-2.5 oq:text-muted oq:pointer-coarse:h-11">
            <Icon name="search" />
            <input
              type="search"
              aria-label="Buscar faixa"
              placeholder="Buscar faixa, ex.: user:7"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="oq:min-w-0 oq:flex-1 oq:text-[12.5px] oq:text-text oq:outline-none oq:placeholder:text-faint"
            />
          </label>
          <div className="oq:flex oq:items-center oq:gap-2">
            <span className="oq:text-xs oq:text-muted">{totals}</span>
            <button
              type="button"
              aria-pressed={problemsOnly}
              onClick={toggleProblemsOnly}
              className={`oq:ml-auto oq:flex oq:h-7 oq:items-center oq:gap-1.5 oq:rounded-full oq:border oq:px-2.5 oq:text-xs oq:pointer-coarse:h-11 ${problemsOnly ? 'oq:border-failed oq:bg-failed/12' : 'oq:border-line-strong'}`}
            >
              <span className="oq:size-[7px] oq:rounded-full oq:bg-failed" />
              Só com problema
            </button>
          </div>
        </div>
      )}
      <div className="oq:flex oq:min-h-0 oq:flex-1 oq:flex-col oq:gap-1.5 oq:overflow-auto oq:p-2">
        {lanes.length === 0 ? (
          <Empty title="Fila vazia">
            Nenhum comando pendente. Escritas feitas pela aplicação aparecem
            aqui assim que são gravadas.
          </Empty>
        ) : visible.length === 0 ? (
          <Empty title="Nenhuma faixa encontrada">
            {search
              ? `Nenhuma faixa contém “${query.trim()}”${problemsOnly ? ' entre as que têm problema' : ''}.`
              : 'Nenhuma faixa está bloqueada ou em nova tentativa.'}
            <button
              type="button"
              onClick={clearFilters}
              className="oq:mt-3 oq:block oq:mx-auto oq:h-8 oq:rounded-lg oq:border oq:border-line-strong oq:px-3 oq:text-text"
            >
              Limpar busca e filtro
            </button>
          </Empty>
        ) : (
          <>
            {cards.map(card)}
            {grouped && (
              <button
                type="button"
                aria-expanded={showHealthy}
                onClick={toggleHealthy}
                className="oq:flex oq:w-full oq:items-center oq:gap-2 oq:rounded-[10px] oq:border oq:border-dashed oq:border-line-strong oq:px-3 oq:py-2.5 oq:text-left oq:text-[12.5px] oq:text-soft oq:pointer-coarse:min-h-11"
              >
                <Icon name={showHealthy ? 'down' : 'right'} />
                <span className="oq:size-[7px] oq:rounded-full oq:bg-ready" />
                {healthy.length} faixas{' '}
                {healthy[0].lane.state === 'paused' ? 'pausadas' : 'prontas'}{' '}
                com um comando cada
              </button>
            )}
            {grouped && showHealthy && healthy.map(card)}
          </>
        )}
      </div>
    </div>
  );
}
