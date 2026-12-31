import type { Command } from '../commands/command';
import { selectDependencies } from '../commands/command-dependencies';
import type { CommandQueue } from '../commands/command-queue';
import { decodePayload, encodePayload } from '../commands/command-records';
import {
  sameAddress,
  selectAddress,
  type CommandAddress,
} from '../commands/command-subject';
import { waitsForItself } from '../commands/wait-cycle';

import type { CommandRegistry } from './command-registry';
import type { CommandSelectors } from './command-selectors';
import type { EngineEvent } from './engine-events';
import type { MissingServerIds } from './identity/missing-server-ids';
import type { ServerIds } from './identity/server-ids';
import {
  commandVersion,
  definitionVersion,
} from './lifecycle/command-migrator';
import type { RecordLifecycle } from './lifecycle/record-lifecycle';
import type { PendingCallers } from './pending-callers';
import type { SyncEngine } from './sync/sync-engine';

/** What a command editor reads, changes and reports to. */
export type CommandEditorOptions = Readonly<{
  queue: CommandQueue;
  registry: CommandRegistry;
  selectors: CommandSelectors;
  callers: PendingCallers;
  lifecycle: Pick<RecordLifecycle, 'editRefusal'>;
  synchronization: Pick<SyncEngine, 'checkExpiry' | 'triggerAutomatic'>;
  serverIds: Pick<ServerIds, 'has'>;
  missingServerIds: Pick<MissingServerIds, 'of' | 'names'>;
  order: 'fifo' | 'lanes';
  /** Runs an operation in the engine's operation queue. */
  run: <T>(operation: () => Promise<T>) => Promise<T>;
  restore: () => Promise<void>;
  emit: (event: EngineEvent) => void;
}>;

/** Replaces the content of commands that are still in the queue. */
export class CommandEditor {
  private readonly queue: CommandQueue;
  private readonly registry: CommandRegistry;
  private readonly selectors: CommandSelectors;
  private readonly callers: PendingCallers;
  private readonly lifecycle: CommandEditorOptions['lifecycle'];
  private readonly synchronization: CommandEditorOptions['synchronization'];
  private readonly serverIds: CommandEditorOptions['serverIds'];
  private readonly missingServerIds: CommandEditorOptions['missingServerIds'];
  private readonly order: 'fifo' | 'lanes';
  private readonly run: CommandEditorOptions['run'];
  private readonly restore: () => Promise<void>;
  private readonly emit: (event: EngineEvent) => void;

  constructor(options: CommandEditorOptions) {
    this.queue = options.queue;
    this.registry = options.registry;
    this.selectors = options.selectors;
    this.callers = options.callers;
    this.lifecycle = options.lifecycle;
    this.synchronization = options.synchronization;
    this.serverIds = options.serverIds;
    this.missingServerIds = options.missingServerIds;
    this.order = options.order;
    this.run = options.run;
    this.restore = options.restore;
    this.emit = options.emit;
  }

  /** See `OfflineEngine.edit`. */
  async edit<P>(id: string, payload: P): Promise<Command<P>> {
    // Encoded now, so later changes to the caller's object do not matter.
    const encoded = encodePayload(payload);
    await this.restore();
    return this.run(async () => {
      const command = this.queue.get(id);
      if (!command) throw notQueued(id);
      const refusal = this.refusal(command);
      if (refusal) throw new Error(`Offline command "${id}" ${refusal}.`);
      const edited = await this.replace(command, decodePayload<P>(encoded));
      const reissued = edited.id !== id;
      if (reissued) this.callers.move(id, edited.id);
      this.emit({
        type: 'edited',
        command: edited,
        ...(reissued ? { previousId: id } : {}),
      });
      this.synchronization.checkExpiry();
      this.synchronization.triggerAutomatic();
      return edited;
    });
  }

  /**
   * Stores new content in a command that has no {@link refusal}, as long as it
   * keeps the subject and lane and could still be sent.
   *
   * @remarks
   * Runs inside the engine's operation queue; the caller wraps it.
   */
  async replace<P>(command: Command, payload: P): Promise<Command<P>> {
    const address = this.address(command, payload);
    const dependsOn = this.dependencies(command, payload, address);
    const refusal =
      this.missingRefusal(command, dependsOn) ??
      this.waitRefusal(command, dependsOn);
    if (refusal) {
      throw new Error(`Offline command "${command.id}" ${refusal}`);
    }
    const edited = await this.queue.edit(command.id, {
      payload,
      createdAt: Date.now(),
      address,
      dependsOn,
    });
    if (!edited) throw notQueued(command.id);
    return edited as Command<P>;
  }

  /** Why the command cannot be edited, or `undefined` when it can. */
  refusal(command: Command): string | undefined {
    if (this.queue.getSnapshot().sendingIds.includes(command.id)) {
      return 'is already sending';
    }
    const refusal = this.lifecycle.editRefusal(command);
    if (refusal) return refusal;
    const definition = this.registry.get(command.type);
    if (
      !definition ||
      commandVersion(command) !== definitionVersion(definition)
    ) {
      return `is not in the format declared for the type "${command.type}"`;
    }
    return undefined;
  }

  /** Whether the content can take the command's place without blocking it. */
  fits(command: Command, payload: unknown): boolean {
    const address = this.address(command, payload);
    const dependsOn = this.dependencies(command, payload, address);
    return this.waitRefusal(command, dependsOn) === undefined;
  }

  /** What the new content depends on, keeping the limits already stored. */
  private dependencies(
    command: Command,
    payload: unknown,
    address: CommandAddress,
  ): Command['dependsOn'] {
    const selector = this.selectors.dependencies(
      this.registry.get(command.type)!,
    );
    return (
      selector &&
      selectDependencies(
        payload,
        {
          id: command.id,
          subject: command.subject ?? address.subject,
          upTo: this.queue.list().at(-1)!.sequence,
          previous: command.dependsOn,
        },
        selector,
      )
    );
  }

  /** Why the content still needs a server ID that will not arrive, if so. */
  private missingRefusal(
    command: Command,
    dependsOn: Command['dependsOn'],
  ): string | undefined {
    const missing = this.missingServerIds.of(command);
    if (!missing) return undefined;
    const { subject } = command;
    const label = `${missing.entity} "${missing.id}", whose server ID will not arrive`;
    if (this.missingServerIds.names(missing, { subject })) {
      return `is about ${label}, and can only be discarded.`;
    }
    return this.missingServerIds.names(missing, { dependsOn })
      ? `still refers to ${label}. Choose another ${missing.entity} or discard it.`
      : undefined;
  }

  /** Why the dependencies would keep the command from ever being sent. */
  private waitRefusal(
    command: Command,
    dependsOn: Command['dependsOn'],
  ): string | undefined {
    // In FIFO, only what is ahead in the queue is sent before the command.
    const commands = this.queue.list();
    if (this.order === 'fifo') {
      const later = commands.find(
        ({ sequence, subject }) =>
          sequence > command.sequence &&
          subject &&
          !this.serverIds.has(subject) &&
          dependsOn?.some(
            ({ entity, id, upTo }) =>
              sequence <= upTo &&
              entity === subject.entity &&
              id === subject.id,
          ),
      );
      return (
        later &&
        `cannot depend on ${later.subject!.entity} "${later.subject!.id}": in FIFO order, command "${later.id}" is sent after it. Enqueue the change as a new command.`
      );
    }
    return waitsForItself(
      { ...command, dependsOn },
      commands,
      this.serverIds.has,
    )
      ? 'would wait for a command that waits for it.'
      : undefined;
  }

  /**
   * The address of the new content, which must be the one the command has.
   *
   * @remarks
   * Compares what both contents select, not the stored address: an older
   * record may keep a lane its type no longer declares. A command without an
   * address, whose selectors failed on its content, takes the new one.
   */
  private address(command: Command, content: unknown): CommandAddress {
    const definition = this.registry.get(command.type)!;
    const selectors = this.selectors.address(definition);
    const next = selectAddress(content, command.id, selectors);
    if (
      (command.subject || command.lane !== undefined) &&
      !sameAddress(selectAddress(command.payload, command.id, selectors), next)
    ) {
      throw new Error(
        `Offline command "${command.id}" cannot move to another subject or lane.`,
      );
    }
    return next;
  }
}

/** The edit must not be lost in silence when its command already left. */
const notQueued = (id: string) =>
  new Error(`Offline command "${id}" is no longer in the queue.`);
