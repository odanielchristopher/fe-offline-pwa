import { useMutation } from '@tanstack/react-query';

import { Entity } from '@shared/config/entity';
import { QueryKeys } from '@shared/config/query-keys';
import { httpClient, idempotencyHeaders } from '@shared/lib/http-client';
import { tanStackOfflineAdapter } from '@shared/lib/query-client';

import type { IUser, UserPayload } from '../types';

export const createUserMutationOptions = tanStackOfflineAdapter.mutationOptions(
  {
    mutationKey: QueryKeys.USERS('create'),
    mutationFn: async (payload: UserPayload, { commandId }) => {
      const response = await httpClient.post<IUser>('/users', payload, {
        headers: idempotencyHeaders(commandId),
      });

      return response.data;
    },
    offline: { lane: (_payload, { commandId }) => `user:create:${commandId}` },
    meta: {
      invalidates: [Entity.USER],
    },
  },
);

export function useCreateUser() {
  return useMutation(createUserMutationOptions);
}
