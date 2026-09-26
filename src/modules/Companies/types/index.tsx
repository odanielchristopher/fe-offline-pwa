export interface ICompany {
  id: string;
  name: string;
  address: string;
}

export type CompanyPayload = Pick<ICompany, 'name' | 'address'>;
