import { mutationOptions, useMutation } from '@tanstack/react-query';

import { Entity } from '@shared/config/entity';
import { httpClient } from '@shared/lib/http-client';

import type { ICompany } from '../types';

type CompanyWithUsers = {
  users?: Array<{ id: string }>;
};

export class CompanyHasUsersError extends Error {
  constructor() {
    super('A empresa possui usuários vinculados.');
    this.name = 'CompanyHasUsersError';
  }
}

export const deleteCompanyMutationOptions = mutationOptions({
  mutationKey: ['companies', 'delete'],
  mutationFn: async (id: ICompany['id']) => {
    const response = await httpClient.get<CompanyWithUsers>(
      `/companies/${id}`,
      { params: { _embed: 'users' } },
    );

    if (response.data.users?.length) {
      throw new CompanyHasUsersError();
    }

    await httpClient.delete(`/companies/${id}`);
    return id;
  },
  networkMode: 'online',
  meta: {
    invalidates: [Entity.COMPANY],
    offline: { discardable: true, enabled: true },
  },
});

export function useDeleteCompany() {
  return useMutation(deleteCompanyMutationOptions);
}
