import { useEffect, useState } from 'react';

import type { OfflineInspector } from '../../offline-inspector';

/** Current time, refreshed by a timer and on every inspector update. */
export function useNow(
  inspector: OfflineInspector,
  active: boolean,
  every = 15_000,
) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const update = () => setNow(Date.now());
    const timer = setInterval(update, every);
    const stop = inspector.subscribe(update);
    return () => {
      clearInterval(timer);
      stop();
    };
  }, [inspector, active, every]);
  return [now, setNow] as const;
}
