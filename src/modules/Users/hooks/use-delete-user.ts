import { useMutation } from '@tanstack/react-query';

import { Entity } from '@shared/config/entity';
import { QueryKeys } from '@shared/config/query-keys';
import { httpClient, idempotencyHeaders } from '@shared/lib/http-client';
import { tanStackOfflineAdapter } from '@shared/lib/query-client';

import type { IUser } from '../types';

export const deleteUserMutationOptions = tanStackOfflineAdapter.mutationOptions(
  {
    mutationKey: QueryKeys.USERS('delete'),
    mutationFn: async (id: IUser['id'], { commandId }) => {
      await httpClient.delete(`/users/${id}`, {
        headers: idempotencyHeaders(commandId),
      });

      return id;
    },
    offline: {
      confirmation: 'local',
      subject: (id) => ({ entity: Entity.USER, id }),
    },
    meta: {
      invalidates: [Entity.USER],
    },
  },
);

export function useDeleteUser() {
  return useMutation(deleteUserMutationOptions);
}
