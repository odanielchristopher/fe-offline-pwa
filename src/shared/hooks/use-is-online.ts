import { useSyncExternalStore } from 'react';

import { connectivity } from '@shared/lib/query-client';

/** Whether the API is reachable, as the app's connectivity monitor sees it. */
export function useIsOnline(): boolean {
  return useSyncExternalStore(
    (onChange) => connectivity.subscribe(onChange),
    () => connectivity.isOnline(),
    () => true,
  );
}
