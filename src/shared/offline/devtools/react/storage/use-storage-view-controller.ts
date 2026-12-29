import { useCallback, useEffect, useState } from 'react';

import type { Command } from '../../../commands/command';
import type { StoredCommands } from '../../../commands/command-queue';
import type { OfflineInspector } from '../../offline-inspector';

import { matchesQueue } from './storage-comparison';

type Input = Readonly<{
  inspector: OfflineInspector;
  /** The queue in memory, compared with what was read. */
  commands: readonly Command[];
}>;

/** Reads the stored collection on open and on demand, keeping the last error. */
export function useStorageViewController({ inspector, commands }: Input) {
  const [data, setData] = useState<StoredCommands>();
  const [readAt, setReadAt] = useState<number>();
  const [reading, setReading] = useState(true);
  const [error, setError] = useState<string>();

  const load = useCallback(
    () =>
      inspector.readStorage().then(
        (stored) => {
          setData(stored);
          setReadAt(Date.now());
          setError(undefined);
          setReading(false);
        },
        (failure: unknown) => {
          setError(
            failure instanceof Error ? failure.message : String(failure),
          );
          setReading(false);
        },
      ),
    [inspector],
  );

  useEffect(() => {
    void load();
  }, [load]);

  return {
    data,
    readAt,
    reading,
    error,
    same: data ? matchesQueue(data.commands, commands) : false,
    read: () => {
      setReading(true);
      void load();
    },
  };
}
