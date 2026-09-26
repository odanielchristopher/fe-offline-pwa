import type { ICompany } from '@modules/Companies/types';

export interface IUser {
  id: string;
  name: string;
  email: string;
  companyId: string;
  company?: ICompany;
}

export type UserPayload = Omit<IUser, 'company' | 'id'>;
