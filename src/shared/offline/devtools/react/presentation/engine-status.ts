import type { EngineInspection } from '../../../engine/inspection';

/** What the sync is doing now: sending, paused or idle. */
export function syncActivity(inspection: EngineInspection): string {
  if (inspection.isSyncing) return 'Sincronizando…';
  return inspection.paused ? 'Envios pausados' : 'Ociosa';
}

/** Badge for the sync mode. */
export const modeLabel = (mode: EngineInspection['mode']) =>
  `Sincronização ${mode === 'manual' ? 'manual' : 'automática'}`;

/** Badge for the send order. */
export const orderLabel = (order: EngineInspection['order']) =>
  order === 'fifo' ? 'FIFO global' : 'FIFO por faixa';

/** Badge for the queue owner, when the engine has one configured. */
export const ownerLabel = (owner: string | null) =>
  owner === null ? 'Sem dono' : `Dono: ${owner}`;
