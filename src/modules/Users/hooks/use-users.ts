import { useQuery } from '@tanstack/react-query';

import { Entity } from '@shared/config/entity';
import { QueryKeys } from '@shared/config/query-keys';
import { httpClient } from '@shared/lib/http-client';
import type { IPaginatedResponse } from '@shared/types/paginated-response';

import type { IUser } from '../types';

type UseUsersParams = {
  page: number;
  perPage: number;
};

export function useUsers({ page, perPage }: UseUsersParams) {
  return useQuery({
    queryKey: QueryKeys.USERS({ page, perPage }),
    queryFn: async () => {
      const response = await httpClient.get<IPaginatedResponse<IUser>>(
        '/users',
        {
          params: { _embed: 'company', _page: page, _per_page: perPage },
        },
      );

      return response.data;
    },
    placeholderData: (previousData) => previousData,
    meta: {
      dependsOn: [Entity.USER, Entity.COMPANY],
      offline: { persist: true },
    },
    staleTime: 1000 * 60 * 5, // 5 minutes
  });
}
