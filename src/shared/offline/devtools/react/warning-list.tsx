import type { EngineInspection } from '../../engine/inspection';
import type { InspectionWarning } from '../warning-evaluator';

import { Empty } from './common/empty';
import { Icon } from './icons';
import type { PanelModel } from './model';
import { describeWarning } from './presentation/warning-text';

type Props = {
  warnings: readonly InspectionWarning[];
  inspection: EngineInspection;
  model: PanelModel;
  onOpen: (id: string) => void;
};

/** Active warnings, each with what happened and how to fix it. */
export function WarningList({ warnings, inspection, model, onOpen }: Props) {
  const sequenceOf = (id: string) => model.byId.get(id)?.command.sequence;
  return (
    <div className="oq:flex oq:flex-1 oq:flex-col oq:gap-3 oq:overflow-auto oq:px-5 oq:py-[18px] oq:@max-[479px]:px-4">
      {warnings.length === 0 && (
        <Empty title="Nenhum aviso ativo">
          Faixas livres, handlers registrados e armazenamento com a durabilidade
          pedida.
        </Empty>
      )}
      {warnings.map((warning, index) => {
        const info = describeWarning(warning, inspection, sequenceOf);
        return (
          <article
            key={`${warning.type}-${index}`}
            className="oq:grid oq:grid-cols-[34px_minmax(0,1fr)_auto] oq:gap-x-3.5 oq:gap-y-1 oq:rounded-xl oq:border oq:border-line oq:bg-surface oq:px-4 oq:py-3.5 oq:@max-[479px]:grid-cols-[34px_minmax(0,1fr)]"
          >
            <span
              className={`oq:row-span-3 oq:grid oq:size-[34px] oq:place-items-center oq:rounded-[9px] ${info.tone.bg} ${info.tone.text}`}
            >
              <Icon name={info.icon} size={17} />
            </span>
            <h3 className="oq:text-sm oq:font-semibold">{info.title}</h3>
            {info.target ? (
              <button
                type="button"
                onClick={() => onOpen(info.target!)}
                className="oq:row-span-3 oq:h-8 oq:self-start oq:rounded-lg oq:border oq:border-line-strong oq:px-3 oq:whitespace-nowrap oq:pointer-coarse:h-11 oq:@max-[479px]:col-start-2 oq:@max-[479px]:row-span-1 oq:@max-[479px]:row-start-4 oq:@max-[479px]:mt-2 oq:@max-[479px]:justify-self-start"
              >
                Ver #{sequenceOf(info.target) ?? info.target.slice(0, 8)}
              </button>
            ) : (
              <span className="oq:row-span-3" />
            )}
            <p className="oq:text-soft">{info.text}</p>
            <p className="oq:mt-0.5 oq:text-xs oq:text-muted">
              <strong className="oq:font-semibold oq:text-soft">
                Como resolver:
              </strong>{' '}
              {info.fix}
            </p>
          </article>
        );
      })}
    </div>
  );
}
