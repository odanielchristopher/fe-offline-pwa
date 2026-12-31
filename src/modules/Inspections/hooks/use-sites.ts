import { useMemo } from 'react';

import { Entity } from '@shared/config/entity';
import { offlineEngine } from '@shared/lib/query-client';
import { useCommands } from '@shared/offline';

import { projectSites } from '../lib/site-projection';

import { useServerSites } from './inspection-queries';

/** Sites of the server and the ones created here that were not sent yet. */
export function useSites() {
  const { data, isLoading } = useServerSites();
  const { commands } = useCommands(offlineEngine);
  const sites = useMemo(() => projectSites(data, commands), [data, commands]);

  /** Finds a site by the ID an inspection has, temporary or not. */
  function findSite(siteId: string) {
    const id = offlineEngine.resolveId(Entity.SITE, siteId);
    return sites?.find((site) => site.id === id);
  }

  return { sites, isLoading, findSite };
}
