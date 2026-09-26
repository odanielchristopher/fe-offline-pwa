import { mutationOptions, useMutation } from '@tanstack/react-query';

import { Entity } from '@shared/config/entity';
import { QueryKeys } from '@shared/config/query-keys';
import { httpClient } from '@shared/lib/http-client';

import type { IUser, UserPayload } from '../types';

export const createUserMutationOptions = mutationOptions({
  mutationKey: QueryKeys.USERS('create'),
  mutationFn: async (payload: UserPayload) => {
    const response = await httpClient.post<IUser>('/users', payload);

    return response.data;
  },
  networkMode: 'online',
  meta: {
    invalidates: [Entity.USER],
    offline: { enabled: true },
  },
});

export function useCreateUser() {
  return useMutation(createUserMutationOptions);
}
