import '../devtools.css';

import type { OfflineInspector } from '../../offline-inspector';
import { HistoryView } from '../history-view';
import { QueueView } from '../queue/queue-view';
import { StatusHeader } from '../status-header';
import { StorageView } from '../storage/storage-view';
import { WarningList } from '../warning-list';

import { DevToolsTrigger } from './devtools-trigger';
import { TabBar } from './tab-bar';
import { useOfflineDevToolsController } from './use-offline-devtools-controller';

/** Corner where the trigger button sits. */
export type DevToolsPosition =
  'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

/** Inspector supplied by the host application and trigger placement. */
export type OfflineDevToolsProps = {
  inspector: OfflineInspector;
  /** Defaults to `bottom-right`. */
  position?: DevToolsPosition;
  /** Distance from the two edges of the corner, in pixels. Defaults to 16. */
  offset?: number;
};

/** Drawer for inspecting the command engine during development. */
export function OfflineDevTools({
  inspector,
  position = 'bottom-right',
  offset = 16,
}: OfflineDevToolsProps) {
  const {
    engine,
    history,
    warnings,
    canPause,
    model,
    open,
    tab,
    setTab,
    tabs,
    selected,
    detailOpen,
    now,
    count,
    failures,
    trigger,
    dialog,
    titleId,
    openPanel,
    closePanel,
    onClosed,
    openCommand,
    closeDetail,
  } = useOfflineDevToolsController(inspector);

  return (
    <div className="oq-root oq:font-sans oq:text-[13px] oq:leading-[1.45] oq:text-text">
      <DevToolsTrigger
        ref={trigger}
        position={position}
        offset={offset}
        count={count}
        failures={failures}
        paused={engine.paused}
        onOpen={openPanel}
      />

      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={onClosed}
        className="oq:@container oq:fixed oq:inset-y-0 oq:right-0 oq:left-auto oq:m-0 oq:h-dvh oq:w-[min(820px,100vw)] oq:overflow-hidden oq:border-l oq:border-line oq:bg-bg oq:p-0 oq:font-sans oq:text-[13px] oq:leading-[1.45] oq:text-text oq:max-[479px]:border-l-0"
      >
        {open && (
          <div className="oq:flex oq:h-full oq:flex-col">
            <StatusHeader
              inspection={engine}
              canPause={canPause}
              titleId={titleId}
              onPause={(paused) => inspector.setPaused(paused)}
              onSync={() => void inspector.sync().catch(() => undefined)}
              onClose={closePanel}
            />
            <TabBar tabs={tabs} active={tab} onChange={setTab} />
            {tab === 'queue' && (
              <QueueView
                inspection={engine}
                model={model}
                selectedId={selected}
                detailOpen={detailOpen}
                now={now}
                onSelect={openCommand}
                onBack={closeDetail}
                onRetry={(id) => inspector.retry(id)}
                canRetry={(id) => inspector.canRetry(id)}
                onDiscard={(id) => inspector.discard(id)}
              />
            )}
            {tab === 'warnings' && (
              <WarningList
                warnings={warnings}
                inspection={engine}
                model={model}
                onOpen={openCommand}
              />
            )}
            {tab === 'history' && (
              <HistoryView
                history={history}
                order={engine.order}
                model={model}
                onOpen={openCommand}
              />
            )}
            {tab === 'storage' && (
              <StorageView
                inspector={inspector}
                commands={model.entries.map(({ command }) => command)}
                order={engine.order}
              />
            )}
          </div>
        )}
      </dialog>
    </div>
  );
}
