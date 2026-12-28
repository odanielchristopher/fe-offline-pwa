import type { InspectionEvent } from '../inspection-history';

import { Empty } from './common/empty';
import { Icon } from './icons';
import type { PanelModel } from './model';
import { EVENTS } from './presentation/events';
import { formatTime } from './presentation/format';

type Props = {
  history: readonly InspectionEvent[];
  order: 'fifo' | 'lanes';
  model: PanelModel;
  onOpen: (id: string) => void;
};

function meta(event: InspectionEvent, order: 'fifo' | 'lanes') {
  const parts = [
    order === 'fifo' ? 'Fila global' : (event.lane ?? 'Faixa padrão'),
  ];
  if (event.action !== 'enqueued' && event.attempts > 0) {
    parts.push(`tentativa ${event.attempts}`);
  }
  if (event.failureKind) parts.push(event.failureKind);
  return parts.join(' · ');
}

/** Session timeline, newest first. */
export function HistoryView({ history, order, model, onOpen }: Props) {
  const events = [...history].reverse();
  return (
    <div className="oq:flex-1 oq:overflow-auto oq:px-5 oq:pt-3.5 oq:pb-5 oq:@max-[479px]:px-4">
      <p className="oq:mb-2.5 oq:text-xs oq:text-muted">
        Transições observadas nesta sessão, da mais recente para a mais antiga.
        O inspetor guarda as últimas 200, só em memória.
      </p>
      {events.length === 0 ? (
        <Empty title="Nenhuma transição ainda">
          Enfileire, envie ou descarte um comando para vê-lo aqui.
        </Empty>
      ) : (
        <div className="oq:relative">
          <div
            aria-hidden="true"
            className="oq:absolute oq:top-3.5 oq:bottom-3.5 oq:left-[95px] oq:w-px oq:bg-line oq:@max-[479px]:left-[13px]"
          />
          <ol aria-label="Histórico">
            {events.map((event) => {
              const look = EVENTS[event.action];
              const live = model.byId.has(event.commandId);
              return (
                <li
                  key={event.sequence}
                  className="oq:relative oq:grid oq:grid-cols-[70px_28px_minmax(0,1fr)_auto] oq:items-center oq:gap-3 oq:py-[7px] oq:@max-[479px]:grid-cols-[28px_minmax(0,1fr)_auto]"
                >
                  <span className="oq:font-mono oq:text-xs oq:text-muted oq:@max-[479px]:hidden">
                    {formatTime(event.at)}
                  </span>
                  <span
                    className={`oq:grid oq:size-7 oq:place-items-center oq:rounded-full oq:border oq:border-current oq:bg-bg ${look.tone}`}
                  >
                    <Icon name={look.icon} size={13} stroke={2.2} />
                  </span>
                  <div className="oq:min-w-0">
                    <div>
                      <span className={`oq:font-semibold ${look.tone}`}>
                        {look.label}
                      </span>{' '}
                      <span className="oq:font-mono oq:text-xs">
                        #{event.commandSequence} {event.commandType}
                      </span>
                    </div>
                    <div className="oq:text-xs oq:text-muted">
                      <span className="oq:hidden oq:@max-[479px]:inline">
                        {formatTime(event.at)} ·{' '}
                      </span>
                      {meta(event, order)}
                    </div>
                  </div>
                  {live && (
                    <button
                      type="button"
                      onClick={() => onOpen(event.commandId)}
                      aria-label={`Abrir #${event.commandSequence}`}
                      className="oq:h-7 oq:rounded-md oq:border oq:border-line-strong oq:px-2.5 oq:text-xs oq:text-soft oq:pointer-coarse:h-11"
                    >
                      Abrir
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}
