import type { Command } from '@shared/offline';

import type { ISite, SiteView } from '../types';

import { SiteCommandType } from './site-commands';

/**
 * The sites read from the server, followed by the ones created on this device
 * and still in the queue.
 *
 * @remarks
 * `undefined` only when there is nothing to show because the sites were never
 * downloaded.
 */
export function projectSites(
  server: readonly ISite[] | undefined,
  commands: readonly Command[],
): SiteView[] | undefined {
  const pending = commands
    .filter(({ type }) => type === SiteCommandType.CREATE)
    .map(({ payload, status }): SiteView => ({
      ...(payload as ISite),
      sync: status,
    }));
  if (!server && pending.length === 0) return undefined;
  return [...(server ?? []), ...pending];
}
