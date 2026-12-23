import type { QueryClient } from '@tanstack/react-query';

import { QueryKeys } from '@shared/config/query-keys';

import type { IInspection } from '../types';

/**
 * Puts the server's answer in the list as soon as a command is confirmed, so
 * the projection does not blink while the list is fetched again.
 */
export function upsertInspection(
  client: QueryClient,
  inspection: IInspection,
): void {
  client.setQueryData<IInspection[]>(
    QueryKeys.INSPECTIONS(inspection.technicianId),
    (list) =>
      list && [...list.filter(({ uid }) => uid !== inspection.uid), inspection],
  );
}
