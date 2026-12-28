import { useState, type ReactNode } from 'react';

import { Icon } from './icons';
import type { LaneView } from './model';
import { laneSummary, type Entry } from './presentation/command-reason';
import { isProblem, SEVERITY, STATES } from './presentation/states';

/** Lanes up to this size show every command; longer ones show a trail. */
const MAX_CHIPS = 5;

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
  const [query, setQuery] = useState('');
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [showHealthy, setShowHealthy] = useState(false);
  const fifo = order === 'fifo';
  const search = fifo ? '' : query.trim().toLowerCase();

  const sorted = [...lanes].sort(
    (a, b) =>
      SEVERITY.indexOf(a.lane.state) - SEVERITY.indexOf(b.lane.state) ||
      a.head.command.sequence - b.head.command.sequence,
  );
  const blocked = sorted.filter(({ lane }) =>
    [
      'failed',
      'waiting-for-handler',
      'waiting-for-lane',
      'waiting-for-migration',
    ].includes(lane.state),
  ).length;
  const retrying = sorted.filter(({ lane }) => lane.state === 'backoff').length;
  let visible = sorted;
  if (search)
    visible = visible.filter(({ label }) =>
      label.toLowerCase().includes(search),
    );
  if (problemsOnly && !fifo)
    visible = visible.filter(({ lane }) => isProblem(lane.state));

  const healthy = visible.filter(
    ({ entries, lane }) =>
      entries.length === 1 &&
      (lane.state === 'ready' || lane.state === 'paused'),
  );
  const grouped = !fifo && !search && healthy.length >= 2;
  const cards = grouped
    ? visible.filter((lane) => !healthy.includes(lane))
    : visible;

  const summary = [
    `${sorted.length} ${sorted.length === 1 ? 'faixa' : 'faixas'}`,
  ];
  if (blocked)
    summary.push(`${blocked} ${blocked === 1 ? 'bloqueada' : 'bloqueadas'}`);
  if (retrying) summary.push(`${retrying} em nova tentativa`);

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
            <span className="oq:text-xs oq:text-muted">
              {summary.join(' · ')}
            </span>
            <button
              type="button"
              aria-pressed={problemsOnly}
              onClick={() => setProblemsOnly(!problemsOnly)}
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
              onClick={() => {
                setQuery('');
                setProblemsOnly(false);
              }}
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
                onClick={() => setShowHealthy(!showHealthy)}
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

function LaneCard({
  view,
  selectedId,
  now,
  onSelect,
  onOpenLane,
}: {
  view: LaneView;
  selectedId?: string;
  now: number;
  onSelect: (id: string) => void;
  onOpenLane: (key: string) => void;
}) {
  const { entries, head, label } = view;
  const state = STATES[view.lane.state];
  const here = entries.some(({ command }) => command.id === selectedId);
  const shown: (Entry | 'gap')[] =
    entries.length <= MAX_CHIPS
      ? [...entries]
      : [...entries.slice(0, 3), 'gap', entries[entries.length - 1]];
  const hidden = entries.length - (MAX_CHIPS - 1);
  const summaryTone =
    view.lane.state === 'failed'
      ? 'oq:text-failed-soft'
      : view.lane.state === 'waiting-for-handler'
        ? 'oq:text-[#D8C4FE]'
        : 'oq:text-muted';

  return (
    <article
      aria-label={`Faixa ${label}`}
      className={`oq:flex oq:flex-col oq:gap-2 oq:rounded-[10px] oq:border oq:px-3 oq:py-2.5 ${here ? 'oq:border-line-focus oq:bg-raised' : 'oq:border-[#222A35] oq:bg-[#13171E]'}`}
    >
      <div className="oq:flex oq:items-center oq:gap-2.5">
        <span
          className={`oq:grid oq:size-7 oq:shrink-0 oq:place-items-center oq:rounded-lg ${state.tone.bg} ${state.tone.text}`}
        >
          <Icon name={state.icon} spin={view.lane.state === 'sending'} />
        </span>
        <div className="oq:min-w-0 oq:flex-1">
          <div className="oq:flex oq:items-baseline oq:gap-2">
            <span className="oq:truncate oq:font-mono oq:text-[12.5px]">
              {label}
            </span>
            <span className="oq:ml-auto oq:shrink-0 oq:text-[11.5px] oq:text-muted">
              {entries.length} {entries.length === 1 ? 'comando' : 'comandos'}
            </span>
          </div>
          <div className={`oq:truncate oq:text-xs ${summaryTone}`}>
            {laneSummary(view.lane, head, now)}
          </div>
        </div>
      </div>
      <ol
        aria-label={`Ordem de envio da faixa ${label}`}
        className="oq:flex oq:flex-wrap oq:items-center oq:gap-1 oq:pl-[38px]"
      >
        {shown.map((item, index) => (
          <li
            key={item === 'gap' ? 'gap' : item.command.id}
            className="oq:flex oq:items-center oq:gap-1"
          >
            {index > 0 && (
              <span className="oq:text-faint">
                <Icon name="right" size={12} stroke={2.2} />
              </span>
            )}
            {item === 'gap' ? (
              <button
                type="button"
                onClick={() => onOpenLane(view.key)}
                aria-label={`Ver os ${entries.length} comandos de ${label} na lista`}
                className="oq:flex oq:h-[26px] oq:items-center oq:gap-1 oq:rounded-md oq:border oq:border-dashed oq:border-line-focus oq:px-2 oq:text-xs oq:text-soft oq:pointer-coarse:h-11"
              >
                ⋯ {hidden}
              </button>
            ) : (
              <Chip
                entry={item}
                selected={item.command.id === selectedId}
                onSelect={onSelect}
              />
            )}
          </li>
        ))}
      </ol>
    </article>
  );
}

function Chip({
  entry,
  selected,
  onSelect,
}: {
  entry: Entry;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const state = STATES[entry.eligibility.state];
  const head = entry.isHead;
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`#${entry.command.sequence} ${entry.command.type}, ${head ? state.label : `aguardando #${entry.blockerSequence}`}`}
      onClick={() => onSelect(entry.command.id)}
      className={`oq:flex oq:h-[26px] oq:items-center oq:gap-1 oq:rounded-md oq:border oq:px-2 oq:font-mono oq:text-xs oq:pointer-coarse:h-11 ${selected ? 'oq:border-mint' : head ? state.tone.border : 'oq:border-line-strong'} ${head ? `${state.tone.bg} ${state.tone.text}` : 'oq:text-soft'}`}
    >
      {head && (
        <Icon
          name={state.icon}
          size={11}
          stroke={2.4}
          spin={entry.eligibility.state === 'sending'}
        />
      )}
      #{entry.command.sequence}
    </button>
  );
}

export function Empty({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="oq:px-6 oq:py-10 oq:text-center oq:text-muted">
      <p className="oq:mb-1 oq:font-semibold oq:text-text">{title}</p>
      <div>{children}</div>
    </div>
  );
}
