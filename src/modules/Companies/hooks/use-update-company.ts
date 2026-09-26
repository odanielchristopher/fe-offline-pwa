import { mutationOptions, useMutation } from '@tanstack/react-query';

import { Entity } from '@shared/config/entity';
import { httpClient } from '@shared/lib/http-client';

import type { CompanyPayload, ICompany } from '../types';

type UpdateCompanyVariables = CompanyPayload & Pick<ICompany, 'id'>;

export const updateCompanyMutationOptions = mutationOptions({
  mutationKey: ['companies', 'update'],
  mutationFn: async ({ id, ...payload }: UpdateCompanyVariables) => {
    const response = await httpClient.patch<ICompany>(
      `/companies/${id}`,
      payload,
    );
    return response.data;
  },
  networkMode: 'online',
  meta: {
    invalidates: [Entity.COMPANY],
    offline: { enabled: true },
  },
});

export function useUpdateCompany() {
  return useMutation(updateCompanyMutationOptions);
}
