import {
  MutationCache,
  onlineManager,
  QueryClient,
  type MutationFunctionContext,
} from '@tanstack/react-query';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

import {
  MemoryStorage,
  OfflineEngine,
  OfflineMutationRegistry,
  OfflineQueryClient,
  TanStackOfflineAdapter,
  type Command,
  type CommandContext,
} from '../../../index';
import { FakeNetwork } from '../../connectivity/fake-network';
import {
  buildMutation,
  createMutationDefinition,
  createPersister,
  persistOfflineClient,
} from '../../test-utils';

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups
    .splice(0)
    .reverse()
    .forEach((cleanup) => cleanup());
  onlineManager.setOnline(true);
  vi.unstubAllEnvs();
});

function setup(queryClient = new QueryClient(), storage = new MemoryStorage()) {
  const connectivity = new FakeNetwork('offline');
  const engine = new OfflineEngine({
    connectivity,
    storage,
    sync: { mode: 'manual' },
  });
  const onBackgroundSuccess = vi.fn();
  const adapter = new TanStackOfflineAdapter(engine, {
    queryClient,
    onBackgroundSuccess,
  });
  cleanups.push(() => {
    adapter.dispose();
    engine.dispose();
    queryClient.clear();
  });
  return {
    adapter,
    engine,
    connectivity,
    onBackgroundSuccess,
    queryClient,
    storage,
  };
}

describe('TanStackOfflineAdapter', () => {
  it('routes awaited writes to the global success callback and local writes to background success', async () => {
    const invalidate = vi.fn();
    const queryClient = new QueryClient({
      mutationCache: new MutationCache({
        onSuccess: (_data, _variables, _context, mutation) => {
          if (!adapter.isLocalConfirmation(mutation.options.mutationFn)) {
            invalidate(mutation.meta);
          }
        },
      }),
    });
    const { adapter, connectivity, engine, onBackgroundSuccess } =
      setup(queryClient);
    onBackgroundSuccess.mockImplementation((definition) =>
      invalidate(definition.meta),
    );
    const declaration = {
      mutationKey: ['users', 'write'],
      mutationFn: async (id: string) => id,
      meta: { offline: { enabled: false } },
    };
    const local = adapter.mutationOptions({
      ...declaration,
      offline: { confirmation: 'local' },
    });
    const server = adapter.mutationOptions(declaration);
    const cache = queryClient.getMutationCache();

    await cache.build(queryClient, local).execute('local');
    expect(invalidate).not.toHaveBeenCalled();
    connectivity.set('online');
    await engine.sync();
    expect(invalidate).toHaveBeenCalledExactlyOnceWith(declaration.meta);

    invalidate.mockClear();
    await cache.build(queryClient, server).execute('server');
    expect(invalidate).toHaveBeenCalledExactlyOnceWith(declaration.meta);
    expect(onBackgroundSuccess).toHaveBeenCalledTimes(1);
  });

  it('returns the server result online and does not repeat the success callback', async () => {
    const { adapter, connectivity, onBackgroundSuccess, queryClient } = setup();
    connectivity.set('online');
    const mutationFn = vi.fn(
      async (id: string, context: MutationFunctionContext & CommandContext) => {
        expect(context.client).toBe(queryClient);
        expect(context.mutationKey).toEqual(['users', 'edit']);
        expect(context.meta).toEqual({ offline: { enabled: false } });
        expect(context.commandId).toEqual(expect.any(String));
        return { id };
      },
    );
    const onSuccess = vi.fn();
    const options = adapter.mutationOptions({
      mutationKey: ['users', 'edit'],
      meta: { offline: { enabled: false } },
      mutationFn,
      onSuccess,
    });
    const mutation = queryClient.getMutationCache().build(queryClient, options);

    await expect(mutation.execute('one')).resolves.toEqual({ id: 'one' });
    expect(mutationFn).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onBackgroundSuccess).not.toHaveBeenCalled();
  });

  it('runs the durable enqueue step while TanStack is offline and waits for the server', async () => {
    onlineManager.setOnline(false);
    const { adapter, connectivity, engine, queryClient, onBackgroundSuccess } =
      setup();
    const mutationFn = vi.fn(async (id: string) => ({ id }));
    const options = adapter.mutationOptions({
      mutationKey: ['users', 'create'],
      mutationFn,
    });
    const mutation = queryClient.getMutationCache().build(queryClient, options);
    const result = mutation.execute('one');

    await vi.waitFor(() => expect(engine.queue.list()).toHaveLength(1));
    expect(mutation.state).toMatchObject({
      status: 'pending',
      isPaused: false,
    });
    expect(engine.queue.list()[0]).toMatchObject({
      type: 'users.create',
      payload: 'one',
    });
    expect(mutationFn).not.toHaveBeenCalled();
    connectivity.set('online');
    await engine.sync();
    await expect(result).resolves.toEqual({ id: 'one' });
    expect(onBackgroundSuccess).not.toHaveBeenCalled();
  });

  it('returns a stored command in local mode and reports the actual result once', async () => {
    const {
      adapter,
      engine,
      connectivity,
      queryClient,
      onBackgroundSuccess,
      storage,
    } = setup();
    const onSuccess = vi.fn((command: Command<string>) => command.id);
    const options = adapter.mutationOptions({
      mutationKey: ['users', 'delete'],
      mutationFn: async (id: string) => ({ deleted: id }),
      offline: { confirmation: 'local' },
      onSuccess,
    });
    const mutation = queryClient.getMutationCache().build(queryClient, options);
    const command = await mutation.execute('one');
    expectTypeOf(command).toEqualTypeOf<Command<string>>();
    expect(command).toMatchObject({ type: 'users.delete', payload: 'one' });
    expect(await storage.get('commands', command.id)).toEqual(command);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onBackgroundSuccess).not.toHaveBeenCalled();

    connectivity.set('online');
    await engine.sync();
    await vi.waitFor(() =>
      expect(onBackgroundSuccess).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          type: 'users.delete',
          mutationKey: ['users', 'delete'],
        }),
        { deleted: 'one' },
        queryClient,
      ),
    );
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('calls background success after a restored server command completes', async () => {
    const previous = setup();
    await previous.engine.enqueue('users.create', 'restored');
    const { adapter, engine, connectivity, onBackgroundSuccess } = setup(
      undefined,
      previous.storage,
    );
    adapter.mutationOptions({
      mutationKey: ['users', 'create'],
      mutationFn: async (id: string) => ({ id }),
    });

    await engine.restore();
    connectivity.set('online');
    await engine.sync();
    expect(onBackgroundSuccess).toHaveBeenCalledTimes(1);
  });

  it('forces retry off and removes scope, including defaults set on the QueryClient', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    cleanups.push(() => warn.mockRestore());
    const queryClient = new QueryClient({
      defaultOptions: { mutations: { retry: 3, scope: { id: 'global' } } },
    });
    const { adapter, connectivity, engine } = setup(queryClient);
    connectivity.set('online');
    const error = new Error('Rejected');
    const mutationFn = vi.fn().mockRejectedValue(error);
    const options = adapter.mutationOptions({
      mutationKey: ['users', 'create'],
      retry: 3,
      scope: { id: 'explicit' },
      mutationFn,
    });
    const mutation = queryClient.getMutationCache().build(queryClient, options);
    await expect(mutation.execute(undefined)).rejects.toBe(error);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('retry is disabled'),
    );
    expect(mutation.options).toMatchObject({
      networkMode: 'always',
      retry: false,
      scope: undefined,
    });
    expect(mutationFn).toHaveBeenCalledTimes(1);
    expect(engine.queue.list()).toMatchObject([
      { status: 'failed', attempts: 1 },
    ]);
  });

  it('requires an explicit type for complex keys and supports a default local confirmation', async () => {
    const { engine, queryClient } = setup();
    const adapter = new TanStackOfflineAdapter(engine, {
      queryClient,
      confirmation: 'local',
    });
    const options = {
      mutationKey: ['users', { method: 'delete' }],
      mutationFn: async () => 'done',
    };
    expect(() => adapter.mutationOptions(options)).toThrow('offline.type');
    const adapted = adapter.mutationOptions({
      ...options,
      offline: { type: 'users.remove' },
    });
    const command = await queryClient
      .getMutationCache()
      .build(queryClient, adapted)
      .execute(undefined);
    expectTypeOf(command).toEqualTypeOf<Command<void>>();
    expect(command.type).toBe('users.remove');
  });

  it('declares the payload version and migrations with the mutation', async () => {
    const storage = new MemoryStorage();
    await storage.set('commands', 'old-1', {
      id: 'old-1',
      type: 'users.create',
      payload: { name: 'Ana Lima' },
      status: 'pending',
      attempts: 0,
      createdAt: 0,
      sequence: 1,
    });
    const { adapter, engine, connectivity, queryClient } = setup(
      undefined,
      storage,
    );
    const mutationFn = vi.fn<(user: { first: string }) => Promise<string>>(
      async () => 'saved',
    );
    const adapted = adapter.mutationOptions({
      mutationKey: ['users', 'create'],
      mutationFn,
      offline: {
        confirmation: 'local',
        version: 2,
        migrate: { 1: (old: { name: string }) => ({ first: old.name }) },
      },
    });
    const command = await queryClient
      .getMutationCache()
      .build(queryClient, adapted)
      .execute({ first: 'Bia' });
    expect(command.version).toBe(2);

    connectivity.set('online');
    await engine.sync();
    expect(mutationFn.mock.calls.map(([payload]) => payload)).toEqual([
      { first: 'Ana Lima' },
      { first: 'Bia' },
    ]);
  });

  it('declares former type names with the mutation', async () => {
    const storage = new MemoryStorage();
    await storage.set('commands', 'old-1', {
      id: 'old-1',
      type: 'users.remove',
      payload: 'user-1',
      status: 'pending',
      attempts: 0,
      createdAt: 0,
      sequence: 1,
    });
    const { adapter, engine, connectivity } = setup(undefined, storage);
    const mutationFn = vi.fn<(id: string) => Promise<string>>(
      async () => 'deleted',
    );
    adapter.mutationOptions({
      mutationKey: ['users', 'delete'],
      mutationFn,
      offline: { replaces: ['users.remove'] },
    });

    connectivity.set('online');
    await engine.sync();
    expect(mutationFn).toHaveBeenCalledExactlyOnceWith(
      'user-1',
      expect.objectContaining({ commandId: 'old-1' }),
    );
  });

  it('leaves the v1 snapshot with only legacy mutations while migrated writes are durable', async () => {
    onlineManager.setOnline(false);
    const persister = createPersister();
    const definition = createMutationDefinition();
    const offlineClient = new OfflineQueryClient({
      persister,
      mutationRegistry: new OfflineMutationRegistry().register(definition),
      sync: { mode: 'manual' },
    });
    const { engine, adapter, queryClient, storage } = setup(
      offlineClient.queryClient,
    );
    const company = buildMutation(offlineClient, definition);
    const options = adapter.mutationOptions({
      mutationKey: ['users', 'update'],
      mutationFn: async (id: string) => id,
    });
    const user = queryClient
      .getMutationCache()
      .build(queryClient, options)
      .execute('user-1');
    const discarded = expect(user).rejects.toThrow('discarded');
    await vi.waitFor(() => expect(engine.queue.list()).toHaveLength(1));
    await persistOfflineClient(offlineClient, persister);

    expect(
      (await persister.restoreClient())?.clientState.mutations.map(
        (mutation) => mutation.mutationKey,
      ),
    ).toEqual([company.options.mutationKey]);
    expect(await storage.list('commands')).toEqual([
      expect.objectContaining({ type: 'users.update', payload: 'user-1' }),
    ]);
    await engine.discard(engine.queue.list()[0].id);
    await discarded;
  });

  it('passes the subject to the command and types it by the variables', async () => {
    const { adapter, engine } = setup();
    adapter.mutationOptions({
      mutationKey: ['visits', 'answer'],
      mutationFn: async (payload: { uid: string }) => payload,
      offline: {
        subject: (payload) => {
          expectTypeOf(payload).toEqualTypeOf<{ uid: string }>();
          return { entity: 'visit', id: payload.uid };
        },
      },
    });
    const command = await engine.enqueue('visits.answer', { uid: '42' });
    expect(command).toMatchObject({
      subject: { entity: 'visit', id: '42' },
      lane: 'visit:42',
    });
  });

  it('passes the dependencies to the command', async () => {
    const { adapter, engine } = setup();
    adapter.mutationOptions({
      mutationKey: ['visits', 'create'],
      mutationFn: async (payload: { siteId: string }) => payload,
      offline: {
        dependsOn: ({ siteId }) => [{ entity: 'site', id: siteId }],
      },
    });
    const { dependsOn } = await engine.enqueue('visits.create', {
      siteId: '7',
    });
    expect(dependsOn).toEqual([{ entity: 'site', id: '7', upTo: 0 }]);
  });

  it('reads the server ID from what the mutation returns', async () => {
    const { adapter, engine, connectivity } = setup();
    adapter.mutationOptions({
      mutationKey: ['sites', 'create'],
      mutationFn: async ({ id }: { id: string }) => ({ id: id.length }),
      offline: {
        subject: ({ id }) => ({ entity: 'site', id }),
        serverId: (site) => {
          expectTypeOf(site).toEqualTypeOf<{ id: number }>();
          return String(site.id);
        },
      },
    });
    const assigned = vi.fn();
    engine.on('serverIdAssigned', assigned);
    await engine.enqueue('sites.create', { id: 'tmp-1' });
    connectivity.set('online');
    await engine.sync();
    expect(assigned).toHaveBeenCalledWith(
      expect.objectContaining({ localId: 'tmp-1', serverId: '5' }),
    );
  });

  it('compacts the writes of a mutation that declares it', async () => {
    const { adapter, engine } = setup();
    adapter.mutationOptions({
      mutationKey: ['visits', 'answer'],
      mutationFn: async (payload: { uid: string; value: number }) => payload,
      offline: {
        subject: ({ uid }) => ({ entity: 'visit', id: uid }),
        compact: (previous, next) => {
          expectTypeOf(next).toEqualTypeOf<{ uid: string; value: number }>();
          return { ...next, value: previous.value + next.value };
        },
      },
    });
    await engine.enqueue('visits.answer', { uid: '42', value: 1 });
    await engine.enqueue('visits.answer', { uid: '42', value: 2 });
    expect(engine.queue.list().map(({ payload }) => payload)).toEqual([
      { uid: '42', value: 3 },
    ]);
  });
});
