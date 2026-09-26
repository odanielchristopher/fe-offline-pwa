import { mutationOptions, useMutation } from '@tanstack/react-query';

import { Entity } from '@shared/config/entity';
import { QueryKeys } from '@shared/config/query-keys';
import { httpClient } from '@shared/lib/http-client';

import type { IUser } from '../types';

export const deleteUserMutationOptions = mutationOptions({
  mutationKey: QueryKeys.USERS('delete'),
  mutationFn: async (id: IUser['id']) => {
    await httpClient.delete(`/users/${id}`);

    return id;
  },
  networkMode: 'online',
  meta: {
    invalidates: [Entity.USER],
    offline: { discardable: true, enabled: true },
  },
});

export function useDeleteUser() {
  return useMutation(deleteUserMutationOptions);
}
