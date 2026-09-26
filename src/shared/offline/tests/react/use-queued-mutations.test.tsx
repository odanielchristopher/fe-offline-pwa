// @vitest-environment jsdom

import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { OfflineMutationRegistry } from '../../core/offline-mutation-registry';
import { OfflineQueryClient } from '../../core/offline-query-client';
import {
  useIsMutationQueued,
  useQueuedMutations,
} from '../../react/use-queued-mutations';
import {
  buildMutation,
  createMutationDefinition,
  createPersister,
} from '../test-utils';

describe('queued mutation hooks', () => {
  it('reacts when a matching mutation is queued and discarded', async () => {
    const definition = createMutationDefinition();
    const registry = new OfflineMutationRegistry().register(definition);
    const offlineClient = new OfflineQueryClient({
      persister: createPersister(),
      mutationRegistry: registry,
    });
    const { result } = renderHook(() =>
      useIsMutationQueued(offlineClient, {
        exact: true,
        mutationKey: definition.mutationKey,
      }),
    );

    expect(result.current).toBe(false);

    act(() => {
      buildMutation(offlineClient, definition);
    });
    await waitFor(() => expect(result.current).toBe(true));

    await act(() =>
      offlineClient.discardQueuedMutations({
        mutationKey: definition.mutationKey,
      }),
    );
    await waitFor(() => expect(result.current).toBe(false));
  });

  it('filters queued variables for project-specific UI decisions', async () => {
    const definition = createMutationDefinition();
    const registry = new OfflineMutationRegistry().register(definition);
    const offlineClient = new OfflineQueryClient({
      persister: createPersister(),
      mutationRegistry: registry,
    });
    const { result } = renderHook(() =>
      useQueuedMutations<unknown, Error, string>(offlineClient, {
        exact: true,
        mutationKey: definition.mutationKey,
        predicate: (mutation) => mutation.state.variables === 'company-2',
      }),
    );

    act(() => {
      buildMutation(offlineClient, definition, { variables: 'company-1' });
      buildMutation(offlineClient, definition, { variables: 'company-2' });
    });

    await waitFor(() =>
      expect(result.current.map(({ variables }) => variables)).toEqual([
        'company-2',
      ]),
    );
  });
});
