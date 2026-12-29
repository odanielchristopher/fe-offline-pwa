import { useState } from 'react';

import type { EngineInspection } from '../../engine/inspection';

import { CommandList } from './command-list';
import { CommandDetail } from './detail/command-detail';
import { Icon } from './icons';
import { LaneList } from './lanes/lane-list';
import type { PanelModel } from './model';

type Props = {
  inspection: EngineInspection;
  model: PanelModel;
  selectedId?: string;
  detailOpen: boolean;
  now: number;
  onSelect: (id: string) => void;
  onBack: () => void;
  onRetry: (id: string) => Promise<void>;
  canRetry: (id: string) => boolean;
  onDiscard: (id: string) => Promise<void>;
};

/**
 * Queue tab: lanes or commands beside the detail.
 *
 * @remarks
 * From 760 px of panel width both columns show. Below that the detail covers
 * the list and "Voltar" returns to it.
 */
export function QueueView({
  inspection,
  model,
  selectedId,
  detailOpen,
  now,
  onSelect,
  onBack,
  onRetry,
  canRetry,
  onDiscard,
}: Props) {
  const [view, setView] = useState<'lanes' | 'commands'>('lanes');
  const [laneFilter, setLaneFilter] = useState<string>();
  const lane = model.lanes.find(({ key }) => key === laneFilter);
  const entry = selectedId ? model.byId.get(selectedId) : undefined;
  const views = [
    {
      key: 'lanes' as const,
      label: inspection.order === 'fifo' ? 'Fila global' : 'Faixas',
      icon: 'lanes' as const,
    },
    { key: 'commands' as const, label: 'Comandos', icon: 'list' as const },
  ];

  return (
    <div className="oq:flex oq:min-h-0 oq:flex-1">
      <div
        className={`oq:flex oq:min-h-0 oq:w-[364px] oq:shrink-0 oq:flex-col oq:border-r oq:border-line oq:@max-[759px]:w-full oq:@max-[759px]:border-r-0 ${detailOpen && entry ? 'oq:@max-[759px]:hidden' : ''}`}
      >
        <div className="oq:px-3.5 oq:pt-3">
          <div
            role="group"
            aria-label="Agrupar a fila"
            className="oq:grid oq:grid-cols-2 oq:gap-0.5 oq:rounded-[9px] oq:border oq:border-line oq:bg-surface oq:p-[3px]"
          >
            {views.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={view === item.key}
                onClick={() => setView(item.key)}
                className={`oq:flex oq:h-[30px] oq:items-center oq:justify-center oq:gap-1.5 oq:rounded-md oq:text-[12.5px] oq:font-medium oq:pointer-coarse:h-10 ${view === item.key ? 'oq:bg-[#2A3240] oq:text-text' : 'oq:text-muted'}`}
              >
                <Icon name={item.icon} />
                {item.label}
              </button>
            ))}
          </div>
        </div>
        {view === 'lanes' ? (
          <LaneList
            lanes={model.lanes}
            order={inspection.order}
            selectedId={selectedId}
            now={now}
            onSelect={onSelect}
            onOpenLane={(key) => {
              setLaneFilter(key);
              setView('commands');
            }}
          />
        ) : (
          <CommandList
            entries={model.entries}
            lane={lane}
            selectedId={selectedId}
            now={now}
            onSelect={onSelect}
            onClearLane={() => setLaneFilter(undefined)}
          />
        )}
      </div>

      <div
        className={`oq:min-w-0 oq:flex-1 oq:overflow-auto oq:px-[22px] oq:pt-[18px] oq:pb-6 oq:@max-[479px]:px-4 oq:@max-[479px]:pb-0 ${detailOpen && entry ? '' : 'oq:@max-[759px]:hidden'}`}
      >
        {entry ? (
          <>
            <button
              type="button"
              onClick={onBack}
              className="oq:mb-3 oq:hidden oq:h-8 oq:items-center oq:gap-1 oq:rounded-lg oq:pr-2 oq:text-soft oq:@max-[759px]:flex oq:pointer-coarse:h-11"
            >
              <Icon name="back" size={16} />
              Voltar
            </button>
            <CommandDetail
              key={entry.command.id}
              entry={entry}
              inspection={inspection}
              now={now}
              onSelect={onSelect}
              onRetry={onRetry}
              canRetry={canRetry(entry.command.id)}
              onDiscard={onDiscard}
            />
          </>
        ) : (
          <div className="oq:grid oq:h-full oq:place-items-center oq:text-center oq:text-muted">
            <div>
              <p className="oq:mb-1 oq:font-semibold oq:text-text">
                Nenhum comando selecionado
              </p>
              <p>Escolha um comando para ver por que ele ainda não saiu.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
