import { useQuery } from '@tanstack/react-query';

import { Entity } from '@shared/config/entity';
import { QueryKeys } from '@shared/config/query-keys';
import { httpClient } from '@shared/lib/http-client';
import type { IPaginatedResponse } from '@shared/types/paginated-response';

import type { ICompany } from '../types';

type UseCompaniesParams = {
  page: number;
  perPage: number;
};

export function useCompanies({ page, perPage }: UseCompaniesParams) {
  return useQuery({
    queryKey: QueryKeys.COMPANIES({ page, perPage }),
    queryFn: async () => {
      const response = await httpClient.get<IPaginatedResponse<ICompany>>(
        '/companies',
        { params: { _page: page, _per_page: perPage } },
      );

      return response.data;
    },
    placeholderData: (previousData) => previousData,
    meta: {
      dependsOn: [Entity.COMPANY],
      offline: { persist: true },
    },
    staleTime: 1000 * 60 * 10, // 10 minutes
  });
}
