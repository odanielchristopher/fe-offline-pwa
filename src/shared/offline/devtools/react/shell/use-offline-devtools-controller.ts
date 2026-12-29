import { useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import type { OfflineInspector } from '../../offline-inspector';
import { sortBySeverity } from '../lanes/lane-overview';
import { buildModel } from '../model';

import type { TabItem, TabKey } from './tab-bar';
import { useNow } from './use-now';

/** Inspector snapshot, open drawer, active tab and selected command. */
export function useOfflineDevToolsController(inspector: OfflineInspector) {
  const { engine, history, warnings, canPause } = useSyncExternalStore(
    inspector.subscribe,
    inspector.getSnapshot,
  );
  const model = useMemo(() => buildModel(engine), [engine]);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<TabKey>('queue');
  const [selectedId, setSelectedId] = useState<string>();
  const [detailOpen, setDetailOpen] = useState(false);
  const [now, setNow] = useNow(inspector, open);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const firstProblem = sortBySeverity(model.lanes)[0]?.head.command.id;
  const selected =
    selectedId && model.byId.has(selectedId) ? selectedId : firstProblem;
  const failures = model.entries.filter(
    ({ eligibility }) => eligibility.state === 'failed',
  ).length;
  const count = model.entries.length;

  const tabs: readonly TabItem[] = [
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

  return {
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
    openPanel: () => {
      setNow(Date.now());
      setOpen(true);
      dialog.current?.showModal();
    },
    closePanel: () => dialog.current?.close(),
    /** Runs when the dialog closes, by the button or by Escape. */
    onClosed: () => {
      setOpen(false);
      trigger.current?.focus();
    },
    openCommand: (id: string) => {
      setSelectedId(id);
      setDetailOpen(true);
      setTab('queue');
    },
    closeDetail: () => setDetailOpen(false),
  };
}
