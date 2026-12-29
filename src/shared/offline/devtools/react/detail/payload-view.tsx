import { Icon } from '../icons';
import { jsonLines } from '../presentation/json-lines';

import { small } from './button-styles';

type Props = {
  payload: unknown;
  copied: boolean;
  onCopy: () => void;
};

/** The payload as stored, with line numbers, colors and a copy button. */
export function PayloadView({ payload, copied, onCopy }: Props) {
  return (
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
          onClick={onCopy}
          className={`oq:ml-auto ${small}`}
        >
          <Icon name="copy" size={12} />
          {copied ? 'Copiado' : 'Copiar JSON'}
        </button>
      </div>
      <pre className="oq:overflow-auto oq:bg-well oq:py-2.5 oq:font-mono oq:text-xs oq:leading-relaxed">
        {jsonLines(payload).map((tokens, index) => (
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
  );
}
