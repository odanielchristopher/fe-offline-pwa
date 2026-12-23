import axios from 'axios';

import { env } from '@shared/config/env';
import { sleep } from '@shared/utils/functions/sleep';

export const httpClient = axios.create({
  baseURL: env.VITE_API_URL,
});

/**
 * Header that lets the API recognize a repeated write (see the offline
 * package's docs/IDEMPOTENCY.md). The command ID survives retries and
 * reloads, so every attempt of the same write carries the same key.
 */
export function idempotencyHeaders(commandId: string) {
  return { 'Idempotency-Key': commandId };
}

httpClient.interceptors.response.use(async (config) => {
  await sleep(1000);

  return config;
});
