import axios from 'axios';

import { env } from '@shared/config/env';
import { sleep } from '@shared/utils/functions/sleep';

export const httpClient = axios.create({
  baseURL: env.VITE_API_URL,
});

httpClient.interceptors.response.use(async (config) => {
  await sleep(1000);

  return config;
});
