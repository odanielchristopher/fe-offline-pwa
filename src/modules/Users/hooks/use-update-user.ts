import { useMutation } from '@tanstack/react-query';

import { Entity } from '@shared/config/entity';
import { QueryKeys } from '@shared/config/query-keys';
import { httpClient, idempotencyHeaders } from '@shared/lib/http-client';
import { tanStackOfflineAdapter } from '@shared/lib/query-client';

import type { IUser, UserPayload } from '../types';

type UpdateUserVariables = UserPayload & Pick<IUser, 'id'>;

export const updateUserMutationOptions = tanStackOfflineAdapter.mutationOptions(
  {
    mutationKey: QueryKeys.USERS('update'),
    mutationFn: async (
      { id, ...payload }: UpdateUserVariables,
      { commandId },
    ) => {
      const response = await httpClient.patch<IUser>(`/users/${id}`, payload, {
        headers: idempotencyHeaders(commandId),
      });

      return response.data;
    },
    offline: { subject: ({ id }) => ({ entity: Entity.USER, id }) },
    meta: {
      invalidates: [Entity.USER],
    },
  },
);

export function useUpdateUser() {
  return useMutation(updateUserMutationOptions);
}
