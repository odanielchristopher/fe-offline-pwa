import {
  ListenerSet,
  type ListenerErrorReporter,
} from '../shared/listener-set';

import type { Command, CommandEvent, QueueSnapshot } from './command';

/**
 * The queue as observers see it: commands, sends in progress and commands
 * waiting for a handler, published as immutable snapshots.
 *
 * @remarks
 * Holds no storage. The queue changes it only after storage succeeds.
 */
export class QueueState {
  private readonly listeners: ListenerSet<[CommandEvent]>;
  private snapshot: QueueSnapshot = {
    commands: [],
    sendingIds: [],
    waitingForHandler: [],
  };
  private canHandle: (command: Command) => boolean = () => true;

  constructor(report: ListenerErrorReporter) {
    this.listeners = new ListenerSet<[CommandEvent]>(report);
  }

  /** Returns the same object until the state publishes a change. */
  getSnapshot(): QueueSnapshot {
    return this.snapshot;
  }

  list(): readonly Command[] {
    return this.snapshot.commands;
  }

  get(id: string): Command | undefined {
    return this.list().find((command) => command.id === id);
  }

  subscribe(listener: (event: CommandEvent) => void): () => void {
    return this.listeners.add(listener);
  }

  /** Replaces every command, as loaded from storage. Nothing is sending. */
  restore(commands: readonly Command[]): void {
    this.publish(commands, [], { type: 'restored', commands });
  }

  add(command: Command): void {
    this.publish([...this.list(), command], this.snapshot.sendingIds, {
      type: 'enqueued',
      command,
    });
  }

  /** Replaces the command in its position, found by the ID it had before. */
  replace(command: Command, previousId = command.id): void {
    const commands = this.list().map((previous) =>
      previous.id === previousId ? command : previous,
    );
    this.publish(commands, this.snapshot.sendingIds, {
      type: 'updated',
      command,
      ...(previousId === command.id ? {} : { previousId }),
    });
  }

  remove(command: Command): void {
    const sendingIds = this.snapshot.sendingIds.filter(
      (id) => id !== command.id,
    );
    this.publish(
      this.list().filter(({ id }) => id !== command.id),
      sendingIds,
      { type: 'removed', command },
    );
  }

  /** Publishes only when the commands being sent change. */
  setSendingIds(ids: readonly string[]): void {
    const current = this.snapshot.sendingIds;
    if (
      ids.length !== current.length ||
      ids.some((id, index) => id !== current[index])
    ) {
      this.publish(this.list(), ids, { type: 'sending', id: ids[0] ?? null });
    }
  }

  /** Publishes only when the commands waiting for a handler change. */
  setCanHandle(canHandle: (command: Command) => boolean): void {
    this.canHandle = canHandle;
    const waitingForHandler = this.waiting(this.list());
    const current = this.snapshot.waitingForHandler;
    if (
      waitingForHandler.length !== current.length ||
      waitingForHandler.some((command, index) => command !== current[index])
    ) {
      this.publish(this.list(), this.snapshot.sendingIds, {
        type: 'handlersChanged',
        waitingForHandler,
      });
    }
  }

  private waiting(commands: readonly Command[]): readonly Command[] {
    return commands.filter(
      (command) => command.status === 'pending' && !this.canHandle(command),
    );
  }

  private publish(
    commands: readonly Command[],
    sendingIds: readonly string[],
    event: CommandEvent,
  ): void {
    this.snapshot = {
      commands,
      sendingIds,
      waitingForHandler: this.waiting(commands),
    };
    this.listeners.notify(event);
  }
}
