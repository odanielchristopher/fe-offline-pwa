// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';

import { MemoryStorage, OfflineEngine, useCommands } from '../../../index';
import { FakeNetwork } from '../../connectivity/fake-network';

it('reads fresh snapshots and supports selectors that build new values', async () => {
  const engine = new OfflineEngine({
    storage: new MemoryStorage(),
    connectivity: new FakeNetwork('offline'),
  });
  const state = renderHook(() => useCommands(engine));
  const selected = renderHook(() =>
    useCommands(engine, (snapshot) =>
      snapshot.commands.map(({ type }) => type),
    ),
  );
  const initial = state.result.current;
  state.rerender();
  expect(state.result.current).toBe(initial);

  await act(async () => {
    const command = await engine.enqueue('users.delete', 'one');
    engine.queue.setSending(command.id);
  });

  expect(state.result.current).not.toBe(initial);
  expect(state.result.current.sendingIds).toEqual([
    state.result.current.commands[0].id,
  ]);
  expect(selected.result.current).toEqual(['users.delete']);
  state.unmount();
  selected.unmount();
  engine.dispose();
});
