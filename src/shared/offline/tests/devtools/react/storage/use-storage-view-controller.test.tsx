// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { Command } from '../../../../commands/command';
import type { StoredCommands } from '../../../../commands/command-queue';
import type { OfflineInspector } from '../../../../devtools';
import { useStorageViewController } from '../../../../devtools/react/storage/use-storage-view-controller';

const command: Command = {
  id: 'a',
  type: 'save',
  payload: null,
  status: 'pending',
  attempts: 0,
  createdAt: 0,
  sequence: 1,
};

const stored = (commands: readonly Command[]): StoredCommands => ({
  collection: 'commands',
  durability: 'persistent',
  commands,
});

/** Only readStorage is used by the controller. */
function inspector(read: () => Promise<StoredCommands>): OfflineInspector {
  return { readStorage: read } as unknown as OfflineInspector;
}

// Without it, React may still have work queued when jsdom is torn down.
afterEach(cleanup);

describe('useStorageViewController', () => {
  it('reads on open and compares with the queue', async () => {
    const { result } = renderHook(() =>
      useStorageViewController({
        inspector: inspector(async () => stored([command])),
        commands: [command],
      }),
    );

    expect(result.current.reading).toBe(true);
    await waitFor(() => expect(result.current.reading).toBe(false));
    expect(result.current.data?.collection).toBe('commands');
    expect(result.current.readAt).toBeTypeOf('number');
    expect(result.current.same).toBe(true);
  });

  it('keeps the error and clears it on the next good read', async () => {
    let fail = true;
    const read = async () => {
      if (fail) throw new Error('quota');
      return stored([]);
    };
    const { result } = renderHook(() =>
      useStorageViewController({
        inspector: inspector(read),
        commands: [command],
      }),
    );

    await waitFor(() => expect(result.current.error).toBe('quota'));
    expect(result.current.reading).toBe(false);
    expect(result.current.data).toBeUndefined();

    fail = false;
    act(() => result.current.read());
    expect(result.current.reading).toBe(true);
    await waitFor(() => expect(result.current.reading).toBe(false));
    expect(result.current.error).toBeUndefined();
    expect(result.current.same).toBe(false);
  });
});
