/* eslint-disable @typescript-eslint/naming-convention */
import '@tanstack/react-query';

import type { Entity } from '@shared/config/entity';

declare module '@tanstack/react-query' {
  interface Register {
    queryMeta: {
      /** Semantic entities represented by this query. */
      entities?: Entity[];
      /** Metadata consumed by the reusable offline source package. */
      offline?: {
        /** Overrides the package-wide query persistence strategy. */
        persist?: boolean;
      };
    };

    mutationMeta: {
      /** Semantic entities invalidated after a successful mutation. */
      invalidates?: Entity[];
      /** Metadata consumed by the reusable offline source package. */
      offline?: {
        /** Allows a paused mutation to be removed by explicit user action. */
        discardable?: boolean;
        /** Overrides the package-wide offline mutation strategy. */
        enabled?: boolean;
      };
    };
  }
}
