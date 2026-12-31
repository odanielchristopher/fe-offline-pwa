import type { Command } from '../../commands/command';
import { hasDependents } from '../../commands/command-dependencies';
import type { CommandQueue } from '../../commands/command-queue';
import type { CommandRegistry } from '../command-registry';
import type { EngineEvent } from '../engine-events';
import { CommandExpiredError, CommandRetiredError } from '../errors';
import type { MissingServerIds } from '../identity/missing-server-ids';
import type { ServerIds } from '../identity/server-ids';
import type { SubjectAligner } from '../identity/subject-aligner';
import type { WaitingReason } from '../inspection';
import type { PendingCallers } from '../pending-callers';

import { commandVersion, definitionVersion } from './command-migrator';
import type { CommandUpgrader } from './command-upgrader';
import type { ExpiryEvaluator } from './expiry-evaluator';
import { hasLaneFollowers } from './lane-followers';
import type { RetiredTypes } from './retired-types';

/** What a record lifecycle reads, changes and reports to. */
export type RecordLifecycleOptions = Readonly<{
  queue: CommandQueue;
  registry: CommandRegistry;
  upgrader: CommandUpgrader;
  aligner: Pick<SubjectAligner, 'align'>;
  missingServerIds: Pick<MissingServerIds, 'failDependents' | 'of'>;
  retiredTypes: RetiredTypes;
  expiry: ExpiryEvaluator;
  serverIds: Pick<ServerIds, 'has'>;
  order: 'fifo' | 'lanes';
  missingHandler: 'wait' | 'strict';
  callers: PendingCallers;
  emit: (event: EngineEvent) => void;
}>;

/**
 * Keeps stored commands in a state the running code can send: upgrades their
 * format, applies retired types and validity, and says which ones wait.
 *
 * @remarks
 * Methods that change the queue run inside the engine's operation queue; the
 * engine wraps the calls.
 */
export class RecordLifecycle {
  private readonly queue: CommandQueue;
  private readonly registry: CommandRegistry;
  private readonly upgrader: CommandUpgrader;
  private readonly aligner: RecordLifecycleOptions['aligner'];
  private readonly missingServerIds: RecordLifecycleOptions['missingServerIds'];
  private readonly retiredTypes: RetiredTypes;
  private readonly expiry: ExpiryEvaluator;
  private readonly serverIds: RecordLifecycleOptions['serverIds'];
  private readonly order: 'fifo' | 'lanes';
  private readonly missingHandler: 'wait' | 'strict';
  private readonly callers: PendingCallers;
  private readonly emit: (event: EngineEvent) => void;

  constructor(options: RecordLifecycleOptions) {
    this.queue = options.queue;
    this.registry = options.registry;
    this.upgrader = options.upgrader;
    this.aligner = options.aligner;
    this.missingServerIds = options.missingServerIds;
    this.retiredTypes = options.retiredTypes;
    this.expiry = options.expiry;
    this.serverIds = options.serverIds;
    this.order = options.order;
    this.missingHandler = options.missingHandler;
    this.callers = options.callers;
    this.emit = options.emit;
  }

  /**
   * Upgrades, retires and expires the commands the queue just loaded, on
   * restoration or after an owner change.
   */
  async prepare(): Promise<void> {
    // Finishes what a page closed while a server ID was being learned left.
    for (const command of this.queue.list()) await this.aligner.align(command);
    // Upgrading first gives declared commands their lanes, which the
    // retired and expired discards check.
    for (const command of this.queue.list()) {
      await this.upgrader.upgrade(command);
    }
    // From the tail, so a run of retired commands at the end of a lane
    // is discarded whole.
    for (const command of [...this.queue.list()].reverse()) {
      await this.retire(command);
    }
    await this.expireDue();
  }

  /** Emits `waitingForHandler` for every loaded command that cannot run yet. */
  announceWaiting(): void {
    for (const command of this.queue.getSnapshot().waitingForHandler) {
      this.emit({
        type: 'waitingForHandler',
        command,
        reason: this.waitingReason(command),
      });
    }
  }

  /** In strict mode, rejects when a command that is not retired cannot run. */
  assertHandlers(): void {
    if (this.missingHandler !== 'strict') return;
    const missing = this.queue
      .list()
      .filter(
        (command) =>
          !this.registry.isRetired(command.type) && !this.canHandle(command),
      );
    if (missing.length) {
      const types = [...new Set(missing.map(({ type }) => type))];
      throw new Error(`Offline command handlers missing: ${types.join(', ')}.`);
    }
  }

  /** Waiting commands that the declaration of `type` lets run. */
  unblockedBy(type: string): readonly Command[] {
    return this.queue
      .getSnapshot()
      .waitingForHandler.filter(
        (command) =>
          this.registry.resolve(command.type)?.type === type &&
          this.canHandle(command),
      );
  }

  /**
   * Removes or fails the commands whose validity ended. Returns which ones and
   * the next deadline.
   */
  async expireDue(): Promise<{
    expired: readonly string[];
    nextDeadline: number | null;
  }> {
    const { expired, nextDeadline } = this.expiry.evaluate(
      this.queue.list(),
      this.queue.getSnapshot().sendingIds,
      Date.now(),
    );
    // Those in the same lane or that depend on it already kept it. A lane the
    // application declared may still hold others about the same record.
    await this.missingServerIds.failDependents(
      expired
        .filter(({ action }) => action === 'discard')
        .map(({ command }) => command),
    );
    for (const { command, action } of expired) {
      const error = new CommandExpiredError(command.id, command.type);
      if (action === 'discard') {
        await this.queue.remove(command.id);
      } else {
        await this.queue.update(command.id, {
          status: 'failed',
          lastError: {
            name: error.name,
            message: error.message,
            kind: 'expired',
          },
          nextAttemptAt: undefined,
        });
      }
      this.callers.reject(command.id, error);
      this.emit({
        type: 'expired',
        command: this.queue.get(command.id) ?? command,
        action,
      });
    }
    return {
      expired: expired.map(({ command }) => command.id),
      nextDeadline,
    };
  }

  /** Whether the running code can execute the command's stored format. */
  canHandle(command: Command): boolean {
    const definition = this.registry.resolve(command.type);
    return (
      definition !== undefined &&
      commandVersion(command) <= definitionVersion(definition)
    );
  }

  /** Why a failed command cannot be retried, or `undefined` when it can. */
  retryRefusal(command: Command): string | undefined {
    const refusal = this.editRefusal(command);
    if (refusal) return refusal;
    if (command.lastError?.kind === 'expired') {
      return 'has expired and can only be edited or discarded';
    }
    const missing = this.missingServerIds.of(command);
    if (missing) {
      return `refers to ${missing.entity} "${missing.id}", whose server ID will not arrive, and can only be edited or discarded`;
    }
    if (this.expiry.isPastDeadline(command, Date.now())) {
      return 'is older than its validity and can only be edited or discarded';
    }
    return undefined;
  }

  /**
   * Why no new content makes the command sendable, or `undefined` when an edit
   * can. Editing renews the validity, so an expired command accepts it.
   */
  editRefusal(command: Command): string | undefined {
    return this.registry.isRetired(command.type)
      ? `has the retired type "${command.type}" and can only be discarded`
      : undefined;
  }

  private waitingReason(command: Command): WaitingReason {
    return this.registry.resolve(command.type)
      ? 'newer-version'
      : 'missing-type';
  }

  /** Applies the configured action to a stored command of a retired type. */
  private async retire(command: Command): Promise<void> {
    const action = this.retiredTypes.actionFor(
      command.type,
      () =>
        hasLaneFollowers(command, this.queue.list(), this.order, (entry) =>
          this.canHandle(entry),
        ) || hasDependents(command, this.queue.list(), this.serverIds.has),
    );
    if (action === 'discard') {
      await this.queue.remove(command.id);
      this.emit({ type: 'retired', command, action });
    } else if (action === 'fail') {
      const { name, message } = new CommandRetiredError(
        command.id,
        command.type,
      );
      await this.queue.update(command.id, {
        status: 'failed',
        lastError: { name, message, kind: 'permanent' },
        nextAttemptAt: undefined,
      });
      this.emit({
        type: 'retired',
        command: this.queue.get(command.id) ?? command,
        action,
      });
    }
  }
}
