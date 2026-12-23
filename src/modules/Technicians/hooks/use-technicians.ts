import { useQuery } from '@tanstack/react-query';

import { QueryKeys } from '@shared/config/query-keys';
import { httpClient } from '@shared/lib/http-client';

import type { ITechnician } from '../types';

/** Technicians who can sign in. Kept offline so the sign-in works without connection. */
export function useTechnicians() {
  return useQuery({
    queryKey: QueryKeys.TECHNICIANS(),
    queryFn: async () => {
      const response = await httpClient.get<ITechnician[]>('/technicians');
      return response.data;
    },
    meta: { offline: { persist: true } },
    staleTime: 1000 * 60 * 60, // 1 hour
  });
}
