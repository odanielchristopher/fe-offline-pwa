import { describe, expect, it, vi } from 'vitest';

import type { Command, CommandEvent } from '../../commands/command';
import { QueueState } from '../../commands/queue-state';

function command(id: string, type = 'save'): Command {
  return {
    id,
    type,
    payload: null,
    status: 'pending',
    attempts: 0,
    createdAt: 0,
    sequence: Number(id.slice(1)),
  };
}

function observed() {
  const state = new QueueState(vi.fn());
  const events: CommandEvent['type'][] = [];
  state.subscribe((event) => events.push(event.type));
  return { state, events };
}

describe('QueueState', () => {
  it('publishes each change as a new snapshot', () => {
    const { state, events } = observed();
    const first = command('c1');
    state.restore([first]);
    const restored = state.getSnapshot();
    state.add(command('c2'));
    state.replace({ ...first, attempts: 1 });
    state.remove(first);

    expect(restored.commands).toEqual([first]);
    expect(state.getSnapshot()).not.toBe(restored);
    expect(state.list().map(({ id }) => id)).toEqual(['c2']);
    expect(events).toEqual(['restored', 'enqueued', 'updated', 'removed']);
  });

  it('publishes sends only when they change and forgets a removed one', () => {
    const { state, events } = observed();
    const first = command('c1');
    state.restore([first, command('c2')]);
    state.setSendingIds(['c1']);
    const sending = state.getSnapshot();
    state.setSendingIds(['c1']);
    state.remove(first);

    expect(sending.sendingIds).toEqual(['c1']);
    expect(state.getSnapshot().sendingIds).toEqual([]);
    expect(events).toEqual(['restored', 'sending', 'removed']);
  });

  it('derives the commands waiting for a handler', () => {
    const { state, events } = observed();
    state.restore([command('c1'), command('c2', 'unknown')]);
    state.setCanHandle(({ type }) => type === 'save');
    state.setCanHandle(({ type }) => type === 'save');

    expect(state.getSnapshot().waitingForHandler.map(({ id }) => id)).toEqual([
      'c2',
    ]);
    expect(events).toEqual(['restored', 'handlersChanged']);
  });

  it('reports a listener error without stopping the other listeners', () => {
    const report = vi.fn();
    const state = new QueueState(report);
    const failure = new Error('listener');
    const other = vi.fn();
    state.subscribe(() => {
      throw failure;
    });
    state.subscribe(other);

    state.restore([]);

    expect(report).toHaveBeenCalledWith(failure);
    expect(other).toHaveBeenCalledOnce();
  });
});
