import { Icon } from '../icons';
import { reason, type Entry } from '../presentation/command-reason';
import { age } from '../presentation/format';
import { STATES } from '../presentation/states';

type Props = {
  entry: Entry;
  selected: boolean;
  now: number;
  onSelect: (id: string) => void;
};

/** One command: state icon, sequence, type, age and why it has not left. */
export function CommandRow({ entry, selected, now, onSelect }: Props) {
  const state = STATES[entry.eligibility.state];
  return (
    <li>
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
          <span className="oq:text-muted">#{entry.command.sequence}</span>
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
}
