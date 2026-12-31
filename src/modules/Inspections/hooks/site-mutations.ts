import { useMutation } from '@tanstack/react-query';

import { Entity } from '@shared/config/entity';
import { QueryKeys } from '@shared/config/query-keys';
import { httpClient } from '@shared/lib/http-client';
import { queryClient, tanStackOfflineAdapter } from '@shared/lib/query-client';

import { SiteCommandType, siteSubject } from '../lib/site-commands';
import { SitesApi } from '../lib/sites-api';
import type { ISite } from '../types';

export const sitesApi = new SitesApi(httpClient);

/**
 * Creates a site under a temporary ID. The server assigns the definitive one,
 * which `serverId` reads from its answer.
 */
export const createSiteMutationOptions = tanStackOfflineAdapter.mutationOptions(
  {
    mutationKey: QueryKeys.SITES('create'),
    mutationFn: async (payload: ISite, { commandId }) => {
      const site = await sitesApi.create(payload, commandId);
      // Listed at once, so its name does not blink while the list is read.
      queryClient.setQueryData<ISite[]>(
        QueryKeys.SITES(),
        (list) => list && [...list.filter(({ id }) => id !== site.id), site],
      );
      return site;
    },
    offline: {
      type: SiteCommandType.CREATE,
      confirmation: 'local',
      subject: ({ id }) => siteSubject(id),
      serverId: (site) => site.id,
    },
    meta: { invalidates: [Entity.SITE] },
  },
);

export function useCreateSite() {
  return useMutation(createSiteMutationOptions);
}
