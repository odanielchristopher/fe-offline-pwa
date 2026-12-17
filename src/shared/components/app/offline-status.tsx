import { useState, useSyncExternalStore } from 'react';

import { Badge } from '@shared/components/ui/badge';
import { Button } from '@shared/components/ui/button';
import { offlineEngine, offlineQueryClient } from '@shared/lib/query-client';
import { useCommands, useOfflineStatus } from '@shared/offline';
import { pluralize } from '@shared/utils/functions/pluralize';

export function OfflineStatus() {
  const status = useOfflineStatus(offlineQueryClient);
  const { commands, sendingIds } = useCommands(offlineEngine);
  const syncStatus = useSyncExternalStore(
    offlineEngine.subscribeSync,
    offlineEngine.getSyncSnapshot,
    offlineEngine.getSyncSnapshot,
  );
  const [syncError, setSyncError] = useState(false);
  const queued =
    status.queuedMutationCount +
    commands.filter(
      ({ id, status }) => status === 'pending' && !sendingIds.includes(id),
    ).length;
  const inFlight = status.inFlightMutationCount + sendingIds.length;
  const failed =
    status.failedMutationCount +
    commands.filter(({ status }) => status === 'failed').length;
  const canSyncCommands =
    offlineEngine.syncMode === 'manual' &&
    status.isOnline &&
    !status.isRestoring &&
    !syncStatus.isSyncing &&
    syncStatus.readyCount > 0;

  async function sync() {
    setSyncError(false);
    const outcomes = await Promise.allSettled([
      status.sync(),
      offlineEngine.sync(),
    ]);
    setSyncError(outcomes.some(({ status }) => status === 'rejected'));
  }

  return (
    <div
      aria-live="polite"
      className="flex items-center gap-2 text-xs text-muted-foreground"
      role="status"
    >
      {status.isRestoring ? (
        <Badge className="border-muted-foreground/15 bg-muted text-muted-foreground">
          Restaurando...
        </Badge>
      ) : status.isOnline ? (
        <Badge className="border-emerald-600/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
          Online
        </Badge>
      ) : (
        <Badge className="border-amber-600/20 bg-amber-500/10 text-amber-700 dark:text-amber-400">
          Offline
        </Badge>
      )}

      {queued > 0 && (
        <span className="hidden sm:inline">
          {pluralize(queued, 'pendente', 'pendentes')}
        </span>
      )}

      {inFlight > 0 && (
        <span className="hidden sm:inline">
          {pluralize(inFlight, 'sincronização', 'sincronizações')}
        </span>
      )}

      {failed > 0 && (
        <Badge className="border-destructive/20 bg-destructive/10 text-destructive">
          {pluralize(failed, 'falha', 'falhas')}
        </Badge>
      )}

      {syncError && (
        <span className="text-destructive">Erro ao sincronizar</span>
      )}

      {(status.canSync || canSyncCommands) && (
        <Button
          onClick={() => void sync()}
          size="xs"
          type="button"
          variant="outline"
        >
          Sincronizar
        </Button>
      )}
    </div>
  );
}
