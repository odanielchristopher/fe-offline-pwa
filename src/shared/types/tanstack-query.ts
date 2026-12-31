/* eslint-disable @typescript-eslint/naming-convention */
import '@tanstack/react-query';

import type { Entity } from '@shared/config/entity';
import type { OfflineMutationMeta, OfflineQueryMeta } from '@shared/offline';

declare module '@tanstack/react-query' {
  interface Register {
    queryMeta: OfflineQueryMeta & {
      /** Entities whose data this query shows, so their writes invalidate it (application-owned). */
      dependsOn?: Entity[];
    };

    mutationMeta: OfflineMutationMeta & {
      /** Semantic entities invalidated after a successful mutation. */
      invalidates?: Entity[];
    };
  }
}
