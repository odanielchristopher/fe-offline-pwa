import type { Command } from '../commands/command';
import type { CommandQueue } from '../commands/command-queue';
import { decodePayload, encodePayload } from '../commands/command-records';

import type { CommandCompactor } from './command-compactor';
import type { CommandRegistry } from './command-registry';
import type { CommandSelectors } from './command-selectors';
import type { EngineEvent } from './engine-events';
import { definitionVersion } from './lifecycle/command-migrator';
import type { OwnerTransitions } from './owner/owner-transitions';
import type { PendingCallers } from './pending-callers';
import type { SyncEngine } from './sync/sync-engine';

/** What a command writer reads, changes and reports to. */
export type CommandWriterOptions = Readonly<{
  queue: CommandQueue;
  registry: CommandRegistry;
  selectors: CommandSelectors;
  callers: PendingCallers;
  compactor: CommandCompactor;
  synchronization: Pick<
    SyncEngine,
    'checkExpiry' | 'triggerAutomatic' | 'trigger'
  >;
  syncMode: 'automatic' | 'manual';
  /** Owner transitions, when the engine has the `owner` option. */
  owner?: OwnerTransitions;
  /** Runs an operation in the engine's operation queue. */
  run: <T>(operation: () => Promise<T>) => Promise<T>;
  restore: () => Promise<void>;
  emit: (event: EngineEvent) => void;
}>;

/** Stores new commands and starts their synchronization. */
export class CommandWriter {
  private readonly queue: CommandQueue;
  private readonly registry: CommandRegistry;
  private readonly selectors: CommandSelectors;
  private readonly callers: PendingCallers;
  private readonly compactor: CommandCompactor;
  private readonly synchronization: CommandWriterOptions['synchronization'];
  private readonly syncMode: 'automatic' | 'manual';
  private readonly owner?: OwnerTransitions;
  private readonly run: CommandWriterOptions['run'];
  private readonly restore: () => Promise<void>;
  private readonly emit: (event: EngineEvent) => void;

  constructor(options: CommandWriterOptions) {
    this.queue = options.queue;
    this.registry = options.registry;
    this.selectors = options.selectors;
    this.callers = options.callers;
    this.compactor = options.compactor;
    this.synchronization = options.synchronization;
    this.syncMode = options.syncMode;
    this.owner = options.owner;
    this.run = options.run;
    this.restore = options.restore;
    this.emit = options.emit;
  }

  /** See `OfflineEngine.enqueue`. */
  enqueue<P>(type: string, payload: P): Promise<Command<P>> {
    return this.write(type, payload);
  }

  /** See `OfflineEngine.send`. */
  send<R>(type: string, payload: unknown): Promise<R> {
    return new Promise<R>((resolve, reject) => {
      void this.write(type, payload, (command) => {
        this.callers.add(command.id, {
          resolve: resolve as (value: unknown) => void,
          reject,
        });
      }).catch(reject);
    });
  }

  private async write<P>(
    type: string,
    payload: P,
    onPersisted?: (command: Command<P>) => void,
  ): Promise<Command<P>> {
    if (this.registry.isRetired(type)) {
      throw new Error(`Offline command type "${type}" is retired.`);
    }
    // Copied now, so later changes to the caller's object do not matter.
    const content = decodePayload<P>(encodePayload(payload));
    await this.restore();
    await this.owner?.settled();
    return this.run(async () => {
      if (this.owner && this.owner.current === null) {
        throw new Error(
          'The offline engine has no owner; call setOwner first.',
        );
      }
      const wasEmpty = this.queue.list().length === 0;
      const definition = this.registry.get(type);
      const compacted = (await this.compactor.compact(type, content)) as
        Command<P> | undefined;
      const command =
        compacted ??
        (await this.queue.enqueue(type, content, {
          version: definition ? definitionVersion(definition) : 1,
          ...(definition
            ? {
                ...this.selectors.address(definition),
                dependsOn: this.selectors.dependencies(definition),
              }
            : {}),
        }));
      // Dispatch and discard wait for this operation, including waiter registration.
      onPersisted?.(command);
      if (compacted) this.emit({ type: 'compacted', command });
      if (!definition) {
        this.emit({
          type: 'waitingForHandler',
          command,
          reason: 'missing-type',
        });
      }
      this.synchronization.checkExpiry();
      if (this.syncMode === 'automatic') {
        this.synchronization.triggerAutomatic();
      } else if (wasEmpty) {
        this.synchronization.trigger(command.id);
      }
      return command;
    });
  }
}
