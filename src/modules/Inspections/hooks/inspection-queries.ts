import { useQuery } from '@tanstack/react-query';

import { Entity } from '@shared/config/entity';
import { QueryKeys } from '@shared/config/query-keys';
import { httpClient } from '@shared/lib/http-client';

import type { IChecklistItem, ISite } from '../types';

import { inspectionsApi } from './inspection-mutations';

const ONE_HOUR = 1000 * 60 * 60;

export function useSites() {
  return useQuery({
    queryKey: QueryKeys.SITES(),
    queryFn: async () => (await httpClient.get<ISite[]>('/sites')).data,
    meta: { offline: { persist: true } },
    staleTime: ONE_HOUR,
  });
}

export function useChecklistItems() {
  return useQuery({
    queryKey: QueryKeys.CHECKLIST_ITEMS(),
    queryFn: async () =>
      (
        await httpClient.get<IChecklistItem[]>('/checklistItems', {
          params: { _sort: 'order' },
        })
      ).data,
    meta: { offline: { persist: true } },
    staleTime: ONE_HOUR,
  });
}

/** Inspections of one technician, as the server has them. */
export function useServerInspections(technicianId: string) {
  return useQuery({
    queryKey: QueryKeys.INSPECTIONS(technicianId),
    queryFn: () => inspectionsApi.list(technicianId),
    meta: { dependsOn: [Entity.INSPECTION], offline: { persist: true } },
    staleTime: 1000 * 60 * 5, // 5 minutes
  });
}
