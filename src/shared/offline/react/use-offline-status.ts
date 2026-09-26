import {
  onlineManager,
  useIsRestoring,
  useMutationState,
  type MutationState,
} from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';

import type { OfflineQueryClient } from '../core/offline-query-client';

type OfflineMutationCounts = {
  queued: number;
  inFlight: number;
  failed: number;
};

/**
 * Reactive, UI-ready projection of offline infrastructure state.
 *
 * @remarks
 * Text, colors, notifications and business decisions remain the consuming
 * application's responsibility.
 */
export type OfflineStatus = {
  /** Current value reported by TanStack Query's `onlineManager`. */
  isOnline: boolean;
  /** Whether persisted state is currently being restored. */
  isRestoring: boolean;
  /** Number of offline-enabled mutations that are pending and paused. */
  queuedMutationCount: number;
  /** Number of offline-enabled mutations currently executing. */
  inFlightMutationCount: number;
  /** Number of offline-enabled mutations in an error state. */
  failedMutationCount: number;
  /** Whether at least one queued or executing mutation exists. */
  hasPendingMutations: boolean;
  /** Synchronization mode configured in `OfflineQueryClient`. */
  syncMode: 'automatic' | 'manual';
  /** Whether the UI can currently offer explicit manual synchronization. */
  canSync: boolean;
  /** Resumes paused mutations through `OfflineQueryClient.sync()`. */
  sync: () => Promise<void>;
};

/**
 * Summarizes TanStack mutation states for the status hook.
 *
 * @param states - Minimal mutation states to classify.
 * @returns Counts grouped as queued, in flight and failed.
 * @internal
 */
export function getOfflineMutationCounts(
  states: Array<Pick<MutationState, 'status' | 'isPaused'>>,
): OfflineMutationCounts {
  return states.reduce<OfflineMutationCounts>(
    (counts, state) => {
      if (state.status === 'error') {
        counts.failed += 1;
      } else if (state.status === 'pending' && state.isPaused) {
        counts.queued += 1;
      } else if (state.status === 'pending') {
        counts.inFlight += 1;
      }

      return counts;
    },
    { queued: 0, inFlight: 0, failed: 0 },
  );
}

/**
 * Subscribes a React component to connectivity, restoration and mutation
 * synchronization state.
 *
 * @param offlineQueryClient - Package client whose mutation policy and sync
 * operation should be observed.
 * @returns A reactive status projection suitable for badges, banners and
 * synchronization controls.
 *
 * @example
 * ```tsx
 * const status = useOfflineStatus(offlineClient);
 *
 * return (
 *   <>
 *     <span>{status.isOnline ? 'Online' : 'Offline'}</span>
 *     {status.canSync && <button onClick={status.sync}>Sync</button>}
 *   </>
 * );
 * ```
 */
export function useOfflineStatus(
  offlineQueryClient: OfflineQueryClient,
): OfflineStatus {
  const isOnline = useSyncExternalStore(
    (onStoreChange) =>
      onlineManager.subscribe(() => {
        onStoreChange();
      }),
    () => onlineManager.isOnline(),
    () => true,
  );
  const isRestoring = useIsRestoring();
  const mutationStates = useMutationState({
    filters: {
      predicate: (mutation) =>
        offlineQueryClient.isMutationOfflineEnabled(mutation),
    },
    select: (mutation) => ({
      status: mutation.state.status,
      isPaused: mutation.state.isPaused,
    }),
  });
  const counts = getOfflineMutationCounts(mutationStates);
  const sync = useCallback(
    () => offlineQueryClient.sync(),
    [offlineQueryClient],
  );
  const hasPendingMutations = counts.queued + counts.inFlight > 0;
  const canSync =
    offlineQueryClient.syncMode === 'manual' &&
    isOnline &&
    !isRestoring &&
    counts.queued > 0;

  return {
    isOnline,
    isRestoring,
    queuedMutationCount: counts.queued,
    inFlightMutationCount: counts.inFlight,
    failedMutationCount: counts.failed,
    hasPendingMutations,
    syncMode: offlineQueryClient.syncMode,
    canSync,
    sync,
  };
}
