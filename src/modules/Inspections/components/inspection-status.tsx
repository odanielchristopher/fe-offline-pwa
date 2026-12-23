import { Badge } from '@shared/components/ui/badge';
import { cn } from '@shared/lib/utils';
import { pluralize } from '@shared/utils/functions/pluralize';

import { statusLabels } from '../lib/inspection-labels';
import type { InspectionView } from '../types';

/** Status of the inspection and of its writes not yet sent. */
export function InspectionStatus({
  inspection,
}: {
  inspection: InspectionView;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge
        className={cn(
          inspection.status === 'completed' &&
            'border-emerald-600/20 bg-emerald-600/10 text-emerald-700 dark:text-emerald-400',
        )}
      >
        {statusLabels[inspection.status]}
      </Badge>
      {inspection.hasFailure ? (
        <Badge className="border-destructive/20 bg-destructive/10 text-destructive">
          Falha no envio
        </Badge>
      ) : (
        inspection.pendingCount > 0 && (
          <Badge className="border-amber-600/20 bg-amber-500/10 text-amber-700 dark:text-amber-400">
            {pluralize(inspection.pendingCount, 'alteração', 'alterações')} a
            enviar
          </Badge>
        )
      )}
    </div>
  );
}
