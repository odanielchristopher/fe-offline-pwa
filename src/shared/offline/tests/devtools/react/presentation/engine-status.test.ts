import { describe, expect, it } from 'vitest';

import {
  modeLabel,
  orderLabel,
  ownerLabel,
  syncActivity,
} from '../../../../devtools/react/presentation/engine-status';
import type { EngineInspection } from '../../../../engine/inspection';

const inspection = (
  patch: Partial<EngineInspection> = {},
): EngineInspection => ({
  order: 'lanes',
  mode: 'manual',
  connectivity: 'online',
  paused: false,
  isSyncing: false,
  commands: [],
  lanes: [],
  ...patch,
});

describe('engine status texts', () => {
  it('puts an ongoing sync before the pause', () => {
    expect(syncActivity(inspection({ isSyncing: true, paused: true }))).toBe(
      'Sincronizando…',
    );
    expect(syncActivity(inspection({ paused: true }))).toBe('Envios pausados');
    expect(syncActivity(inspection())).toBe('Ociosa');
  });

  it('names the mode, the order and the owner', () => {
    expect(modeLabel('manual')).toBe('Sincronização manual');
    expect(modeLabel('automatic')).toBe('Sincronização automática');
    expect(orderLabel('fifo')).toBe('FIFO global');
    expect(orderLabel('lanes')).toBe('FIFO por faixa');
    expect(ownerLabel(null)).toBe('Sem dono');
    expect(ownerLabel('t1')).toBe('Dono: t1');
  });
});
