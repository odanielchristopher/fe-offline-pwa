import type { CommandQueue } from '../../commands/command-queue';
import { SerialOperations } from '../../shared/serial-operations';
import type { EngineEvent } from '../engine-events';
import { CommandDiscardedError, CommandOwnerChangedError } from '../errors';
import { ServerIds } from '../identity/server-ids';
import type { PendingCallers } from '../pending-callers';
import type { SyncEngine } from '../sync/sync-engine';

import { OwnerScope } from './owner-scope';

/** What owner transitions read, change and report to. */
export type OwnerTransitionsOptions = Readonly<{
  scope: OwnerScope;
  queue: CommandQueue;
  serverIds: ServerIds;
  callers: PendingCallers;
  synchronization: Pick<
    SyncEngine,
    'idle' | 'refresh' | 'checkExpiry' | 'triggerAutomatic'
  >;
  /** Runs an operation in the engine's operation queue. */
  run: <T>(operation: () => Promise<T>) => Promise<T>;
  restore: () => Promise<void>;
  /** Prepares the commands the queue just loaded. */
  prepareLoaded: () => Promise<void>;
  emit: (event: EngineEvent) => void;
}>;

/**
 * Changes and clears the owner of the queue, one transition at a time.
 *
 * @remarks
 * While the owner changes, the engine is inactive: no command is sent.
 */
export class OwnerTransitions {
  private readonly scope: OwnerScope;
  private readonly queue: CommandQueue;
  private readonly serverIds: ServerIds;
  private readonly callers: PendingCallers;
  private readonly synchronization: OwnerTransitionsOptions['synchronization'];
  private readonly run: OwnerTransitionsOptions['run'];
  private readonly restore: () => Promise<void>;
  private readonly prepareLoaded: () => Promise<void>;
  private readonly emit: (event: EngineEvent) => void;
  private readonly transitions = new SerialOperations();
  private switching = false;

  constructor(options: OwnerTransitionsOptions) {
    this.scope = options.scope;
    this.queue = options.queue;
    this.serverIds = options.serverIds;
    this.callers = options.callers;
    this.synchronization = options.synchronization;
    this.run = options.run;
    this.restore = options.restore;
    this.prepareLoaded = options.prepareLoaded;
    this.emit = options.emit;
  }

  /** The current owner, or `null` when none. */
  get current(): string | null {
    return this.scope.current;
  }

  /** Whether commands may be sent: there is an owner and it is not changing. */
  isActive(): boolean {
    return this.scope.current !== null && !this.switching;
  }

  /** Resolves when the transitions started so far have ended. */
  settled(): Promise<void> {
    return this.transitions.run(async () => undefined);
  }

  /** See `OfflineEngine.setOwner`. */
  set(owner: string | null): Promise<void> {
    return this.transitions.run(async () => {
      if (owner !== null) OwnerScope.validate(owner);
      await this.restore();
      if (owner === this.scope.current) return;
      this.switching = true;
      this.synchronization.refresh();
      try {
        await this.switchTo(owner);
        await this.prepareLoaded();
      } finally {
        // Triggers that fired during the switch found the engine inactive.
        this.synchronization.checkExpiry();
        this.synchronization.triggerAutomatic();
      }
    });
  }

  /** See `OfflineEngine.clearOwner`. */
  clear(owner: string): Promise<void> {
    return this.transitions.run(async () => {
      OwnerScope.validate(owner);
      await this.restore();
      await this.run(() => this.erase(owner));
      this.synchronization.checkExpiry();
    });
  }

  /** Waits for the current send and moves the queue to `owner`'s collection. */
  private async switchTo(owner: string | null): Promise<void> {
    const scope = this.scope;
    try {
      await this.synchronization.idle();
      await this.run(async () => {
        const previous = scope.current;
        if (owner !== null) {
          const last = await scope.last();
          if (last !== undefined && last !== owner) {
            const pendingCount = await this.queue.countStored(
              OwnerScope.collection(last),
            );
            const action = await scope.decide({
              previous: last,
              next: owner,
              pendingCount,
            });
            if (action === 'clear') await this.erase(last);
          }
          await scope.remember(owner);
        }
        this.callers.rejectAll((id) => new CommandOwnerChangedError(id));
        await this.serverIds.use(
          owner === null ? null : ServerIds.collection(owner),
        );
        await this.queue.useCollection(
          owner === null ? null : OwnerScope.collection(owner),
        );
        scope.current = owner;
        this.emit({ type: 'ownerChanged', owner, previous });
      });
    } finally {
      this.switching = false;
      this.synchronization.refresh();
    }
  }

  /** Deletes an owner's commands, server IDs and other stores. Runs in the operation queue. */
  private async erase(owner: string): Promise<void> {
    const commands = await this.queue.clearCollection(
      OwnerScope.collection(owner),
    );
    for (const { id } of commands) {
      this.callers.reject(id, new CommandDiscardedError(id));
    }
    // After the commands, which may still need them.
    await this.serverIds.clear(ServerIds.collection(owner));
    await this.scope.clearStores(owner);
    this.emit({ type: 'ownerCleared', owner, commands });
  }
}
