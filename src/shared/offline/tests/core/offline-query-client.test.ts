import {
  focusManager,
  type Mutation,
  mutationOptions,
  onlineManager,
} from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { OfflineMutationRegistry } from '../../core/offline-mutation-registry';
import { OfflineQueryClient } from '../../core/offline-query-client';
import {
  buildMutation,
  createMutationDefinition,
  createPersister,
  persistOfflineClient,
} from '../test-utils';

describe('OfflineQueryClient', () => {
  it('initializes the online manager from the browser state', () => {
    const wasOnline = onlineManager.isOnline();

    vi.stubGlobal('navigator', { onLine: false });

    new OfflineQueryClient({ persister: createPersister() });

    expect(onlineManager.isOnline()).toBe(false);

    vi.unstubAllGlobals();
    onlineManager.setOnline(wasOnline);
  });

  it('gives query meta precedence over the global persistence strategy', async () => {
    const offlineClient = new OfflineQueryClient({
      persister: createPersister(),
      persistence: { strategy: { mode: 'all' } },
    });

    await offlineClient.queryClient.fetchQuery({
      queryKey: ['local-opt-out'],
      queryFn: async () => 'data',
      meta: { offline: { persist: false } },
    });

    const query = offlineClient.queryClient
      .getQueryCache()
      .find({ queryKey: ['local-opt-out'] });
    const shouldDehydrateQuery =
      offlineClient.persistOptions.dehydrateOptions?.shouldDehydrateQuery;

    expect(query).toBeDefined();
    expect(shouldDehydrateQuery?.(query!)).toBe(false);
  });

  it('persists only successful queries in custom mode', async () => {
    const offlineClient = new OfflineQueryClient({
      persister: createPersister(),
      persistence: {
        strategy: { mode: 'custom', shouldPersistQuery: () => true },
      },
    });

    await offlineClient.queryClient.fetchQuery({
      queryKey: ['ok'],
      queryFn: async () => 'data',
    });
    await offlineClient.queryClient
      .fetchQuery({
        queryKey: ['failed'],
        queryFn: async () => {
          throw new Error('boom');
        },
        retry: false,
      })
      .catch(() => undefined);

    const cache = offlineClient.queryClient.getQueryCache();
    const shouldDehydrateQuery =
      offlineClient.persistOptions.dehydrateOptions?.shouldDehydrateQuery;

    expect(shouldDehydrateQuery?.(cache.find({ queryKey: ['ok'] })!)).toBe(
      true,
    );
    expect(shouldDehydrateQuery?.(cache.find({ queryKey: ['failed'] })!)).toBe(
      false,
    );
  });

  it('delegates post-success behavior to the application callback', async () => {
    const onSuccess = vi.fn();
    const offlineClient = new OfflineQueryClient({
      persister: createPersister(),
      mutations: { onSuccess },
    });

    await offlineClient.queryClient
      .getMutationCache()
      .build(offlineClient.queryClient, {
        mutationKey: ['any'],
        mutationFn: async () => 'ok',
      })
      .execute(undefined);

    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess.mock.calls[0]?.[1]).toBe(offlineClient.queryClient);
  });

  it('persists only paused, registered mutations enabled by policy', () => {
    const definition = createMutationDefinition();
    const registry = new OfflineMutationRegistry().register(definition);
    const offlineClient = new OfflineQueryClient({
      persister: createPersister(),
      mutationRegistry: registry,
      mutations: { strategy: { mode: 'explicit' } },
    });
    const mutation = buildMutation(offlineClient, definition);
    const shouldDehydrateMutation =
      offlineClient.persistOptions.dehydrateOptions?.shouldDehydrateMutation;

    expect(shouldDehydrateMutation?.(mutation as unknown as Mutation)).toBe(
      true,
    );

    mutation.state.isPaused = false;
    expect(shouldDehydrateMutation?.(mutation as unknown as Mutation)).toBe(
      false,
    );
  });

  it('exposes the same mutation policy used by persistence', () => {
    const enabledByStrategy = createMutationDefinition({
      mutationKey: ['companies', 'create'],
      meta: undefined,
    });
    const disabledLocally = createMutationDefinition({
      mutationKey: ['companies', 'delete'],
      meta: { offline: { enabled: false } },
    });
    const registry = new OfflineMutationRegistry()
      .register(enabledByStrategy)
      .register(disabledLocally);
    const offlineClient = new OfflineQueryClient({
      persister: createPersister(),
      mutationRegistry: registry,
      mutations: { strategy: { mode: 'all' } },
    });
    const enabledMutation = offlineClient.queryClient
      .getMutationCache()
      .build(offlineClient.queryClient, enabledByStrategy);
    const disabledMutation = offlineClient.queryClient
      .getMutationCache()
      .build(offlineClient.queryClient, disabledLocally);

    expect(offlineClient.isMutationOfflineEnabled(enabledMutation)).toBe(true);
    expect(offlineClient.isMutationOfflineEnabled(disabledMutation)).toBe(
      false,
    );
  });

  it('keeps a restored mutation paused during an offline boot', async () => {
    const wasOnline = onlineManager.isOnline();
    const mutationFn = vi.fn(async (name: string) => name);
    const definition = createMutationDefinition({ mutationFn });
    const registry = new OfflineMutationRegistry().register(definition);
    const automatic = new OfflineQueryClient({
      persister: createPersister(),
      mutationRegistry: registry,
      sync: { mode: 'automatic' },
      connectivity: { getInitialOnlineState: () => false },
    });
    const mutation = buildMutation(automatic, definition);

    automatic.queryClient.mount();
    const restore = automatic.onRestoreSuccess();

    await vi.waitFor(() => expect(mutation.state.isPaused).toBe(true));
    expect(mutationFn).not.toHaveBeenCalled();

    onlineManager.setOnline(true);
    await restore;

    expect(mutationFn).toHaveBeenCalledOnce();

    automatic.queryClient.unmount();
    onlineManager.setOnline(wasOnline);
  });

  it('does not implicitly resume manual mutations on reconnect or focus', async () => {
    const wasOnline = onlineManager.isOnline();
    const mutationFn = vi.fn(async (name: string) => name);
    const definition = createMutationDefinition({ mutationFn });
    const registry = new OfflineMutationRegistry().register(definition);
    const manual = new OfflineQueryClient({
      persister: createPersister(),
      mutationRegistry: registry,
      sync: { mode: 'manual' },
      connectivity: { getInitialOnlineState: () => false },
    });
    const mutation = buildMutation(manual, definition);

    manual.queryClient.mount();
    await manual.onRestoreSuccess();
    onlineManager.setOnline(true);
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mutation.state.isPaused).toBe(true);
    expect(mutationFn).not.toHaveBeenCalled();

    await manual.sync();

    expect(mutationFn).toHaveBeenCalledOnce();

    manual.queryClient.unmount();
    focusManager.setFocused(undefined);
    onlineManager.setOnline(wasOnline);
  });
});

describe('discardQueuedMutations', () => {
  it('discards only the selected, paused and explicitly discardable mutation', async () => {
    const definition = createMutationDefinition();
    const registry = new OfflineMutationRegistry().register(definition);
    const offlineClient = new OfflineQueryClient({
      persister: createPersister(),
      mutationRegistry: registry,
    });
    buildMutation(offlineClient, definition, { variables: 'company-1' });
    buildMutation(offlineClient, definition, { variables: 'company-2' });

    const result = await offlineClient.discardQueuedMutations({
      exact: true,
      mutationKey: definition.mutationKey,
      predicate: (mutation) => mutation.state.variables === 'company-1',
    });

    expect(result).toMatchObject({
      discarded: [{ variables: 'company-1' }],
      rejected: [],
    });
    expect(offlineClient.queryClient.getMutationCache().getAll()).toHaveLength(
      1,
    );
    expect(
      offlineClient.queryClient.getMutationCache().getAll()[0]?.state.variables,
    ).toBe('company-2');
  });

  it('reports why matching mutations cannot be discarded', async () => {
    const running = createMutationDefinition({
      mutationKey: ['companies', 'running'],
    });
    const settled = createMutationDefinition({
      mutationKey: ['companies', 'settled'],
    });
    const notDiscardable = createMutationDefinition({
      mutationKey: ['companies', 'protected'],
      meta: { offline: { discardable: false, enabled: true } },
    });
    const disabled = createMutationDefinition({
      mutationKey: ['companies', 'disabled'],
      meta: { offline: { discardable: true, enabled: false } },
    });
    const registry = new OfflineMutationRegistry()
      .register(running)
      .register(settled)
      .register(notDiscardable)
      .register(disabled);
    const offlineClient = new OfflineQueryClient({
      persister: createPersister(),
      mutationRegistry: registry,
    });

    buildMutation(offlineClient, running, {
      isPaused: false,
      variables: 'running',
    });
    buildMutation(offlineClient, settled, {
      isPaused: false,
      status: 'success',
      variables: 'settled',
    });
    buildMutation(offlineClient, notDiscardable, {
      variables: 'protected',
    });
    buildMutation(offlineClient, disabled, { variables: 'disabled' });

    const result = await offlineClient.discardQueuedMutations();

    expect(result.discarded).toEqual([]);
    expect(result.rejected).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: 'already-running' }),
        expect.objectContaining({ reason: 'not-paused' }),
        expect.objectContaining({ reason: 'not-discardable' }),
        expect.objectContaining({ reason: 'not-offline-enabled' }),
      ]),
    );
  });

  it('removes the mutation from IndexedDB immediately, even with throttling', async () => {
    const persister = createPersister(60_000);
    const definition = createMutationDefinition();
    const registry = new OfflineMutationRegistry().register(definition);
    const offlineClient = new OfflineQueryClient({
      persister,
      mutationRegistry: registry,
    });
    buildMutation(offlineClient, definition);
    await persistOfflineClient(offlineClient, persister);

    expect(
      (await persister.restoreClient())?.clientState.mutations,
    ).toHaveLength(1);

    await offlineClient.discardQueuedMutations({
      mutationKey: definition.mutationKey,
    });

    expect(
      (await persister.restoreClient())?.clientState.mutations,
    ).toHaveLength(0);
  });

  it('does not replay a discarded mutation on the next synchronization', async () => {
    const wasOnline = onlineManager.isOnline();
    const mutationFn = vi.fn(async (id: string) => id);
    const definition = createMutationDefinition({ mutationFn });
    const registry = new OfflineMutationRegistry().register(definition);
    const offlineClient = new OfflineQueryClient({
      persister: createPersister(),
      mutationRegistry: registry,
      connectivity: { getInitialOnlineState: () => false },
    });
    buildMutation(offlineClient, definition);

    await offlineClient.discardQueuedMutations({
      mutationKey: definition.mutationKey,
    });
    onlineManager.setOnline(true);
    await offlineClient.sync();

    expect(mutationFn).not.toHaveBeenCalled();
    onlineManager.setOnline(wasOnline);
  });

  it('does not invoke mutation callbacks when discarding', async () => {
    const onSettled = vi.fn();
    const definition = mutationOptions({
      ...createMutationDefinition(),
      onSettled,
    });
    const registry = new OfflineMutationRegistry().register(definition);
    const offlineClient = new OfflineQueryClient({
      persister: createPersister(),
      mutationRegistry: registry,
    });
    buildMutation(offlineClient, definition);

    await offlineClient.discardQueuedMutations({
      mutationKey: definition.mutationKey,
    });

    expect(onSettled).not.toHaveBeenCalled();
  });
});
