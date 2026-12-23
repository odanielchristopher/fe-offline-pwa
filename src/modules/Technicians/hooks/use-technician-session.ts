import { useSyncExternalStore } from 'react';

import { technicianSession } from '@shared/lib/query-client';

export function useTechnicianSession() {
  return useSyncExternalStore(
    technicianSession.subscribe,
    technicianSession.getSnapshot,
    technicianSession.getSnapshot,
  );
}
