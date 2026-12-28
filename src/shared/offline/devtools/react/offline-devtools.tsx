import './devtools.css';

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react';

import type { OfflineInspector } from '../offline-inspector';

import { HistoryView } from './history-view';
import { Logo } from './icons';
import { buildModel } from './model';
import { SEVERITY } from './presentation/states';
import { QueueView } from './queue-view';
import { StatusHeader } from './status-header';
import { StorageView } from './storage-view';
import { WarningList } from './warning-list';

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

type Tab = 'queue' | 'warnings' | 'history' | 'storage';

/** Current time, refreshed by a timer and on every inspector update. */
function useNow(inspector: OfflineInspector, active: boolean, every = 15_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const update = () => setNow(Date.now());
    const timer = setInterval(update, every);
    const stop = inspector.subscribe(update);
    return () => {
      clearInterval(timer);
      stop();
    };
  }, [inspector, active, every]);
  return [now, setNow] as const;
}

/** Drawer for inspecting the command engine during development. */
export function OfflineDevTools({
  inspector,
  position = 'bottom-right',
  offset = 16,
}: OfflineDevToolsProps) {
  const { engine, history, warnings, canPause } = useSyncExternalStore(
    inspector.subscribe,
    inspector.getSnapshot,
  );
  const model = useMemo(() => buildModel(engine), [engine]);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('queue');
  const [selectedId, setSelectedId] = useState<string>();
  const [detailOpen, setDetailOpen] = useState(false);
  const [now, setNow] = useNow(inspector, open);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const firstProblem = [...model.lanes].sort(
    (a, b) => SEVERITY.indexOf(a.lane.state) - SEVERITY.indexOf(b.lane.state),
  )[0]?.head.command.id;
  const selected =
    selectedId && model.byId.has(selectedId) ? selectedId : firstProblem;
  const failures = model.entries.filter(
    ({ eligibility }) => eligibility.state === 'failed',
  ).length;
  const count = model.entries.length;

  const [vertical, horizontal] = position.split('-') as [
    'top' | 'bottom',
    'left' | 'right',
  ];
  const place: CSSProperties = { [vertical]: offset, [horizontal]: offset };

  function openCommand(id: string) {
    setSelectedId(id);
    setDetailOpen(true);
    setTab('queue');
  }

  const tabs: { key: Tab; label: string; count: number; alert?: boolean }[] = [
    { key: 'queue', label: 'Fila', count },
    {
      key: 'warnings',
      label: 'Avisos',
      count: warnings.length,
      alert: warnings.length > 0,
    },
    { key: 'history', label: 'Histórico', count: history.length },
    { key: 'storage', label: 'Armazenamento', count },
  ];

  return (
    <div className="oq-root oq:font-sans oq:text-[13px] oq:leading-[1.45] oq:text-text">
      <button
        ref={trigger}
        type="button"
        style={place}
        aria-label={`Offline Query DevTools: ${count} ${count === 1 ? 'comando' : 'comandos'} na fila${failures ? `, ${failures} com falha` : ''}${engine.paused ? ', envios pausados' : ''}`}
        onClick={() => {
          setNow(Date.now());
          setOpen(true);
          dialog.current?.showModal();
        }}
        className="oq:fixed oq:z-[2147483000] oq:flex oq:h-11 oq:items-center oq:gap-2.5 oq:rounded-full oq:border oq:border-line oq:bg-bg oq:pr-3.5 oq:pl-2 oq:text-text oq:shadow-[0_8px_24px_rgb(15_18_24/0.25)] oq:max-[479px]:pr-3"
      >
        <Logo />
        <span className="oq:text-[13px] oq:font-semibold">{count}</span>
        {failures > 0 ? (
          <span className="oq:flex oq:items-center oq:gap-1.5 oq:text-xs oq:text-failed oq:max-[479px]:hidden">
            <span className="oq:size-2 oq:rounded-full oq:bg-failed" />
            {failures} {failures === 1 ? 'falha' : 'falhas'}
          </span>
        ) : engine.paused ? (
          <span className="oq:flex oq:items-center oq:gap-1.5 oq:text-xs oq:text-paused oq:max-[479px]:hidden">
            <span className="oq:size-2 oq:rounded-full oq:bg-paused" />
            pausado
          </span>
        ) : null}
      </button>

      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => {
          setOpen(false);
          trigger.current?.focus();
        }}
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
              onClose={() => dialog.current?.close()}
            />
            <div
              role="tablist"
              aria-label="Visões do inspetor"
              className="oq:flex oq:shrink-0 oq:gap-1 oq:overflow-x-auto oq:border-b oq:border-line oq:px-4"
            >
              {tabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  onClick={() => setTab(item.key)}
                  className={`oq:flex oq:h-11 oq:shrink-0 oq:items-center oq:gap-2 oq:border-b-2 oq:px-3 oq:font-medium ${tab === item.key ? 'oq:border-mint oq:text-text' : 'oq:border-transparent oq:text-muted'}`}
                >
                  {item.label}
                  <span
                    className={`oq:min-w-5 oq:rounded-full oq:px-1.5 oq:text-center oq:text-[11px] oq:leading-[18px] ${item.alert ? 'oq:bg-failed/16 oq:text-failed-soft' : 'oq:bg-[#1C222C] oq:text-queued'}`}
                  >
                    {item.count}
                  </span>
                </button>
              ))}
            </div>
            {tab === 'queue' && (
              <QueueView
                inspection={engine}
                model={model}
                selectedId={selected}
                detailOpen={detailOpen}
                now={now}
                onSelect={openCommand}
                onBack={() => setDetailOpen(false)}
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
