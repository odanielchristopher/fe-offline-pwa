import { useMemo } from 'react';

import { offlineEngine } from '@shared/lib/query-client';
import { useCommands } from '@shared/offline';

import { InspectionProjection } from '../lib/inspection-projection';

import { useServerInspections } from './inspection-queries';

/** Inspections of the technician with the pending writes applied. */
export function useInspections(technicianId: string) {
  const server = useServerInspections(technicianId);
  const { commands, sendingIds } = useCommands(offlineEngine);
  const inspections = useMemo(
    () => InspectionProjection.apply(server.data ?? [], commands, technicianId),
    [server.data, commands, technicianId],
  );
  return { ...server, inspections, commands, sendingIds };
}
