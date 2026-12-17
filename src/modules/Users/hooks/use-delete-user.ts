import { useMutation } from '@tanstack/react-query';

import { Entity } from '@shared/config/entity';
import { QueryKeys } from '@shared/config/query-keys';
import { httpClient } from '@shared/lib/http-client';
import { tanStackOfflineAdapter } from '@shared/lib/query-client';

import type { IUser } from '../types';

export const deleteUserMutationOptions = tanStackOfflineAdapter.mutationOptions(
  {
    mutationKey: QueryKeys.USERS('delete'),
    mutationFn: async (id: IUser['id']) => {
      await httpClient.delete(`/users/${id}`);

      return id;
    },
    offline: { confirmation: 'local', lane: (id) => `user:${id}` },
    meta: {
      invalidates: [Entity.USER],
    },
  },
);

export function useDeleteUser() {
  return useMutation(deleteUserMutationOptions);
}
