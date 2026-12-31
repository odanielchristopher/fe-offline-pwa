import type { EngineInspection } from '../../../engine/inspection';
import { Icon } from '../icons';
import type { Entry } from '../presentation/command-reason';

import { small } from './button-styles';
import { CommandActions } from './command-actions';
import { PayloadView } from './payload-view';
import { useCommandDetailController } from './use-command-detail-controller';

type Props = {
  entry: Entry;
  inspection: EngineInspection;
  now: number;
  onSelect: (id: string) => void;
  onRetry: (id: string) => Promise<void>;
  /** Whether the engine accepts a retry; expired and retired commands do not. */
  canRetry: boolean;
  onDiscard: (id: string) => Promise<void>;
};

/** Why a command has not left yet, its data and the actions on it. */
export function CommandDetail({
  entry,
  inspection,
  now,
  onSelect,
  onRetry,
  canRetry,
  onDiscard,
}: Props) {
  const { command, eligibility } = entry;
  const { state, sending, headline, text, fields, copied, copy } =
    useCommandDetailController({ entry, inspection, now });

  return (
    <section
      aria-label="Detalhes do comando"
      className="oq:flex oq:flex-col oq:gap-4"
    >
      <div className="oq:flex oq:flex-wrap oq:items-start oq:gap-3">
        <div className="oq:min-w-0">
          <div className="oq:font-mono oq:text-xs oq:text-muted">
            Comando #{command.sequence}
          </div>
          <h3 className="oq:mt-0.5 oq:font-mono oq:text-lg oq:font-medium oq:break-all">
            {command.type}
          </h3>
        </div>
        <span
          className={`oq:ml-auto oq:flex oq:items-center oq:gap-1.5 oq:rounded-full oq:px-2.5 oq:py-1 oq:text-xs oq:font-semibold oq:whitespace-nowrap ${state.tone.bg} ${state.tone.text}`}
        >
          <Icon name={state.icon} size={13} stroke={2.2} spin={sending} />
          {state.label}
        </span>
      </div>

      <div
        className={`oq:rounded-[10px] oq:border oq:px-3.5 oq:py-3 ${state.tone.border} ${state.tone.bg}`}
      >
        <div className={`oq:font-semibold ${state.tone.text}`}>{headline}</div>
        <p className="oq:mt-1 oq:text-[#D3D8E1]">{text}</p>
        {'blockerId' in eligibility && (
          <button
            type="button"
            onClick={() => onSelect(eligibility.blockerId)}
            className="oq:mt-2 oq:text-mint oq:underline"
          >
            Ir para #{entry.blockerSequence}
          </button>
        )}
      </div>

      <dl className="oq:grid oq:grid-cols-[132px_minmax(0,1fr)] oq:gap-x-3.5 oq:gap-y-2.5 oq:@max-[479px]:grid-cols-1 oq:@max-[479px]:gap-y-1">
        <dt className="oq:text-muted">ID</dt>
        <dd className="oq:flex oq:min-w-0 oq:items-center oq:gap-2 oq:@max-[479px]:mb-2">
          <code className="oq:truncate oq:font-mono oq:text-xs">
            {command.id}
          </code>
          <button type="button" onClick={() => copy('id')} className={small}>
            <Icon name="copy" size={12} />
            {copied === 'id' ? 'Copiado' : 'Copiar'}
          </button>
        </dd>
        {fields.map(([label, value, mono]) => (
          <div key={label} className="oq:contents">
            <dt className="oq:text-muted">{label}</dt>
            <dd
              className={`oq:@max-[479px]:mb-2 ${mono ? 'oq:font-mono oq:text-xs' : ''}`}
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>

      {command.lastError && (
        <div className="oq:overflow-hidden oq:rounded-[10px] oq:border oq:border-failed/35">
          <div className="oq:flex oq:items-center oq:gap-2 oq:bg-failed/10 oq:px-3 oq:py-2 oq:text-xs oq:font-semibold oq:text-failed-soft">
            Último erro
            <span className="oq:rounded-full oq:bg-failed/18 oq:px-2 oq:font-mono oq:font-medium">
              {command.lastError.kind ?? command.lastError.name}
            </span>
          </div>
          <p className="oq:whitespace-pre-line oq:px-3 oq:py-2.5 oq:font-mono oq:text-xs oq:break-words oq:text-[#F3D0D0]">
            {command.lastError.message}
          </p>
        </div>
      )}

      <PayloadView
        payload={command.payload}
        copied={copied === 'payload'}
        onCopy={() => copy('payload')}
      />

      <CommandActions
        id={command.id}
        sequence={command.sequence}
        failed={command.status === 'failed'}
        canRetry={canRetry}
        sending={sending}
        onRetry={onRetry}
        onDiscard={onDiscard}
      />
    </section>
  );
}
