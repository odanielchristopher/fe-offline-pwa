import { Badge } from '@shared/components/ui/badge';
import { Button } from '@shared/components/ui/button';
import { offlineQueryClient } from '@shared/lib/query-client';
import { useOfflineStatus } from '@shared/offline';
import { pluralize } from '@shared/utils/functions/pluralize';

export function OfflineStatus() {
  const status = useOfflineStatus(offlineQueryClient);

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

      {status.queuedMutationCount > 0 && (
        <span className="hidden sm:inline">
          {pluralize(status.queuedMutationCount, 'pendente', 'pendentes')}
        </span>
      )}

      {status.inFlightMutationCount > 0 && (
        <span className="hidden sm:inline">
          {pluralize(
            status.inFlightMutationCount,
            'sincronização',
            'sincronizações',
          )}
        </span>
      )}

      {status.failedMutationCount > 0 && (
        <Badge className="border-destructive/20 bg-destructive/10 text-destructive">
          {pluralize(status.failedMutationCount, 'falha', 'falhas')}
        </Badge>
      )}

      {status.canSync && (
        <Button
          onClick={() => void status.sync()}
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
