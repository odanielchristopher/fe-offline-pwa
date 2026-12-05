import { useSyncExternalStore } from 'react';

import type { QueueSnapshot } from '../../commands/command';
import type { OfflineEngine } from '../../engine/offline-engine';

/** Reads the reactive queue snapshot or a value selected from it. */
export function useCommands(engine: OfflineEngine): QueueSnapshot;
export function useCommands<T>(
  engine: OfflineEngine,
  select: (snapshot: QueueSnapshot) => T,
): T;
export function useCommands<T>(
  engine: OfflineEngine,
  select?: (snapshot: QueueSnapshot) => T,
): T | QueueSnapshot {
  const { queue } = engine;
  const snapshot = useSyncExternalStore(
    queue.subscribe,
    queue.getSnapshot,
    queue.getSnapshot,
  );
  return select ? select(snapshot) : snapshot;
}
