import { useEffect, useRef, useState } from 'react';

import type { EngineInspection } from '../../engine/inspection';

import { Icon } from './icons';
import { explain } from './presentation/command-explanation';
import type { Entry } from './presentation/command-reason';
import { age, formatDateTime, until } from './presentation/format';
import { jsonLines } from './presentation/json-lines';
import { STATES } from './presentation/states';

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

const button =
  'oq:flex oq:h-9 oq:items-center oq:justify-center oq:gap-2 oq:rounded-lg oq:px-3.5 oq:pointer-coarse:h-11';
const small =
  'oq:flex oq:h-[26px] oq:shrink-0 oq:items-center oq:gap-1.5 oq:rounded-md oq:border oq:border-line-strong oq:px-2 oq:text-xs oq:text-soft oq:pointer-coarse:h-11';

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
  const state = STATES[eligibility.state];
  const [headline, text] = explain(entry, inspection, now);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [copied, setCopied] = useState<'id' | 'payload'>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const sending = eligibility.state === 'sending';

  useEffect(() => () => clearTimeout(timer.current), []);

  function copy(kind: 'id' | 'payload') {
    const value =
      kind === 'id' ? command.id : JSON.stringify(command.payload, null, 2);
    void navigator.clipboard?.writeText(value).catch(() => undefined);
    setCopied(kind);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(undefined), 1400);
  }

  async function act(action: (id: string) => Promise<void>) {
    setPending(true);
    setError(undefined);
    try {
      await action(command.id);
      setConfirming(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setPending(false);
    }
  }

  const fields: [string, string, boolean?][] = [
    ['Faixa', entry.label, inspection.order === 'lanes' && entry.lane !== null],
    [
      'Posição na faixa',
      entry.isHead
        ? 'Cabeça (próximo a sair)'
        : `Atrás de #${entry.blockerSequence}`,
    ],
    [
      'Enfileirado em',
      `${formatDateTime(command.createdAt)} (${age(command.createdAt, now)})`,
    ],
    [
      'Tentativas',
      sending ? `${command.attempts + 1} em curso` : String(command.attempts),
    ],
  ];
  if (eligibility.state === 'backoff') {
    fields.push([
      'Próxima tentativa',
      `${until(eligibility.nextAttemptAt, now)} · ${formatDateTime(eligibility.nextAttemptAt)}`,
    ]);
  }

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
        {eligibility.state === 'queued' && (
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
          <p className="oq:px-3 oq:py-2.5 oq:font-mono oq:text-xs oq:break-words oq:text-[#F3D0D0]">
            {command.lastError.message}
          </p>
        </div>
      )}

      <div className="oq:overflow-hidden oq:rounded-[10px] oq:border oq:border-line">
        <div className="oq:flex oq:items-center oq:border-b oq:border-line oq:bg-surface oq:py-1.5 oq:pr-2 oq:pl-3">
          <span className="oq:text-xs oq:font-semibold oq:text-soft">
            Payload
          </span>
          <span className="oq:ml-2 oq:text-[11.5px] oq:text-muted oq:@max-[479px]:hidden">
            como gravado no armazenamento
          </span>
          <button
            type="button"
            onClick={() => copy('payload')}
            className={`oq:ml-auto ${small}`}
          >
            <Icon name="copy" size={12} />
            {copied === 'payload' ? 'Copiado' : 'Copiar JSON'}
          </button>
        </div>
        <pre className="oq:overflow-auto oq:bg-well oq:py-2.5 oq:font-mono oq:text-xs oq:leading-relaxed">
          {jsonLines(command.payload).map((tokens, index) => (
            <div key={index} className="oq:flex">
              <span className="oq:w-9 oq:shrink-0 oq:pr-3 oq:text-right oq:text-faint oq:select-none">
                {index + 1}
              </span>
              <span className="oq:whitespace-pre">
                {tokens.map((token, part) => (
                  <span key={part} className={token.className}>
                    {token.text}
                  </span>
                ))}
              </span>
            </div>
          ))}
        </pre>
      </div>

      {error && (
        <p role="alert" className="oq:text-failed-soft">
          Não foi possível concluir a ação. {error}
        </p>
      )}

      {confirming ? (
        <div
          role="alertdialog"
          aria-label="Confirmar descarte"
          className="oq:rounded-[10px] oq:border oq:border-failed/50 oq:bg-failed/8 oq:p-3.5"
        >
          <p className="oq:mb-1 oq:font-semibold oq:text-failed-soft">
            Descartar #{command.sequence} da fila e do armazenamento?
          </p>
          <p className="oq:mb-3 oq:text-[#D3D8E1]">
            A escrita não será enviada. Quem aguarda o resultado recebe
            CommandDiscardedError.
          </p>
          <div className="oq:flex oq:gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => void act(onDiscard)}
              className={`${button} oq:bg-failed oq:font-semibold oq:text-[#2A0B0B]`}
            >
              Confirmar descarte
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className={`${button} oq:border oq:border-line-strong`}
            >
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <div className="oq:flex oq:flex-wrap oq:gap-2 oq:@max-[479px]:sticky oq:@max-[479px]:bottom-0 oq:@max-[479px]:-mx-4 oq:@max-[479px]:border-t oq:@max-[479px]:border-line oq:@max-[479px]:bg-bg oq:@max-[479px]:px-4 oq:@max-[479px]:py-3">
          {command.status === 'failed' && canRetry && (
            <button
              type="button"
              disabled={pending}
              onClick={() => void act(onRetry)}
              className={`${button} oq:bg-mint oq:font-semibold oq:text-on-mint oq:@max-[479px]:flex-1`}
            >
              <Icon name="reopened" size={15} stroke={2.2} />
              Reenviar
            </button>
          )}
          <button
            type="button"
            disabled={sending || pending}
            onClick={() => setConfirming(true)}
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
    </section>
  );
}
