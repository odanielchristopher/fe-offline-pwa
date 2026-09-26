import { describe, expect, it } from 'vitest';

import { getOfflineMutationCounts } from '../../react/use-offline-status';

describe('offline UI status', () => {
  it('summarizes queued, in-flight and failed mutations', () => {
    const counts = getOfflineMutationCounts([
      { status: 'pending', isPaused: true },
      { status: 'pending', isPaused: true },
      { status: 'pending', isPaused: false },
      { status: 'error', isPaused: false },
      { status: 'success', isPaused: false },
    ]);

    expect(counts).toEqual({ queued: 2, inFlight: 1, failed: 1 });
  });
});
