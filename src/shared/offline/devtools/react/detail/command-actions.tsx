import { Icon } from '../icons';

import { button } from './button-styles';
import { useCommandActionsController } from './use-command-actions-controller';

/** On a phone-sized panel, actions stay at the bottom while the detail scrolls. */
const pinned =
  'oq:@max-[479px]:sticky oq:@max-[479px]:bottom-0 oq:@max-[479px]:-mx-4 oq:@max-[479px]:border-t oq:@max-[479px]:border-line oq:@max-[479px]:bg-bg oq:@max-[479px]:px-4 oq:@max-[479px]:py-3';

type Props = {
  id: string;
  sequence: number;
  /** Whether the command stopped with a terminal failure. */
  failed: boolean;
  /** Whether the engine accepts a retry; expired and retired commands do not. */
  canRetry: boolean;
  /** A command being sent cannot be discarded until the attempt ends. */
  sending: boolean;
  onRetry: (id: string) => Promise<void>;
  onDiscard: (id: string) => Promise<void>;
};

/** Retry and discard, with the inline confirmation and the error of the last try. */
export function CommandActions({
  id,
  sequence,
  failed,
  canRetry,
  sending,
  onRetry,
  onDiscard,
}: Props) {
  const {
    confirming,
    pending,
    error,
    askDiscard,
    cancelDiscard,
    retry,
    discard,
  } = useCommandActionsController({ id, onRetry, onDiscard });

  return (
    <>
      {error && (
        <p role="alert" className="oq:text-failed-soft">
          Não foi possível concluir a ação. {error}
        </p>
      )}

      {confirming ? (
        <div className={pinned}>
          <div
            role="alertdialog"
            aria-label="Confirmar descarte"
            className="oq:rounded-[10px] oq:border oq:border-failed/50 oq:bg-failed/8 oq:p-3.5"
          >
            <p className="oq:mb-1 oq:font-semibold oq:text-failed-soft">
              Descartar #{sequence} da fila e do armazenamento?
            </p>
            <p className="oq:mb-3 oq:text-[#D3D8E1]">
              A escrita não será enviada. Quem aguarda o resultado recebe
              CommandDiscardedError.
            </p>
            <div className="oq:flex oq:gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={discard}
                className={`${button} oq:bg-failed oq:font-semibold oq:text-[#2A0B0B]`}
              >
                Confirmar descarte
              </button>
              <button
                type="button"
                onClick={cancelDiscard}
                className={`${button} oq:border oq:border-line-strong`}
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className={`oq:flex oq:flex-wrap oq:gap-2 ${pinned}`}>
          {failed && canRetry && (
            <button
              type="button"
              disabled={pending}
              onClick={retry}
              className={`${button} oq:bg-mint oq:font-semibold oq:text-on-mint oq:@max-[479px]:flex-1`}
            >
              <Icon name="reopened" size={15} stroke={2.2} />
              Reenviar
            </button>
          )}
          <button
            type="button"
            disabled={sending || pending}
            onClick={askDiscard}
            className={`${button} oq:border oq:border-failed/45 oq:text-failed-soft oq:disabled:opacity-45 oq:@max-[479px]:flex-1`}
          >
            <Icon name="discarded" size={15} />
            Descartar
          </button>
          {sending && (
            <span className="oq:self-center oq:text-xs oq:text-muted">
              Descartar fica disponível quando o envio terminar.
            </span>
          )}
        </div>
      )}
    </>
  );
}
