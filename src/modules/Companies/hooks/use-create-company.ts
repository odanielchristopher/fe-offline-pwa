import { mutationOptions, useMutation } from '@tanstack/react-query';

import { Entity } from '@shared/config/entity';
import { httpClient } from '@shared/lib/http-client';

import type { CompanyPayload, ICompany } from '../types';

export const createCompanyMutationOptions = mutationOptions({
  mutationKey: ['companies', 'create'],
  mutationFn: async (payload: CompanyPayload) => {
    const response = await httpClient.post<ICompany>('/companies', payload);
    return response.data;
  },
  networkMode: 'online',
  meta: {
    invalidates: [Entity.COMPANY],
    offline: { enabled: true },
  },
});

export function useCreateCompany() {
  return useMutation(createCompanyMutationOptions);
}
