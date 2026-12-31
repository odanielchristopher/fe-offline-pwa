import type { AxiosInstance } from 'axios';

import { idempotencyHeaders } from '@shared/lib/http-client';

import type { ISite } from '../types';

/** Site endpoints of the demonstration API, which assigns the ID. */
export class SitesApi {
  private readonly http: AxiosInstance;

  constructor(http: AxiosInstance) {
    this.http = http;
  }

  async list(): Promise<ISite[]> {
    return (await this.http.get<ISite[]>('/sites')).data;
  }

  async create({ name, address }: ISite, key: string): Promise<ISite> {
    const response = await this.http.post<ISite>(
      '/sites',
      { name, address },
      { headers: idempotencyHeaders(key) },
    );
    return response.data;
  }
}
