import { Icon } from '../icons';
import type { LaneView } from '../model';
import { laneSummary, type Entry } from '../presentation/command-reason';
import { STATES } from '../presentation/states';

import { laneTrail } from './lane-overview';

/** One lane: its state, summary and send order. */
export function LaneCard({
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
  const { items, hidden } = laneTrail(entries);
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
        {items.map((item, index) => (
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
