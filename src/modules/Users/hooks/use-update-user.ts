import { useMutation } from '@tanstack/react-query';

import { Entity } from '@shared/config/entity';
import { QueryKeys } from '@shared/config/query-keys';
import { httpClient } from '@shared/lib/http-client';
import {
  onServerMutationSuccess,
  tanStackOfflineAdapter,
} from '@shared/lib/query-client';

import type { IUser, UserPayload } from '../types';

type UpdateUserVariables = UserPayload & Pick<IUser, 'id'>;

export const updateUserMutationOptions = tanStackOfflineAdapter.mutationOptions(
  {
    mutationKey: QueryKeys.USERS('update'),
    mutationFn: async ({ id, ...payload }: UpdateUserVariables) => {
      const response = await httpClient.patch<IUser>(`/users/${id}`, payload);

      return response.data;
    },
    onSuccess: onServerMutationSuccess,
    meta: {
      invalidates: [Entity.USER],
    },
  },
);

export function useUpdateUser() {
  return useMutation(updateUserMutationOptions);
}
