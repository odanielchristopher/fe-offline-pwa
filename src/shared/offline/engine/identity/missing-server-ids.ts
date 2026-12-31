import type { Command, CommandSubject } from '../../commands/command';
import type { CommandQueue } from '../../commands/command-queue';
import { subjectKey } from '../../commands/command-subject';
import type { CommandRegistry } from '../command-registry';
import type { EngineEvent } from '../engine-events';
import { CommandDependencyError } from '../errors';
import type { PendingCallers } from '../pending-callers';

import type { ServerIds } from './server-ids';

/** What this class reads, changes and reports to. */
export type MissingServerIdsOptions = Readonly<{
  queue: CommandQueue;
  registry: Pick<CommandRegistry, 'resolve'>;
  serverIds: Pick<ServerIds, 'has'>;
  callers: Pick<PendingCallers, 'reject'>;
  emit: (event: EngineEvent) => void;
}>;

/** A record whose server ID will not arrive, and who would have brought it. */
type LostRecord = Readonly<{ record: CommandSubject; sequence: number }>;

/**
 * Holds back the commands that name a record whose server ID will never
 * arrive, because the command that would bring it left the queue.
 *
 * @remarks
 * They fail instead of leaving with it: what to do about each one is a decision
 * of the person. Runs inside the engine's operation queue; the callers wrap it.
 */
export class MissingServerIds {
  private readonly queue: CommandQueue;
  private readonly registry: MissingServerIdsOptions['registry'];
  private readonly serverIds: MissingServerIdsOptions['serverIds'];
  private readonly callers: MissingServerIdsOptions['callers'];
  private readonly emit: (event: EngineEvent) => void;

  constructor(options: MissingServerIdsOptions) {
    this.queue = options.queue;
    this.registry = options.registry;
    this.serverIds = options.serverIds;
    this.callers = options.callers;
    this.emit = options.emit;
  }

  /**
   * Fails what the given commands leave without a server ID. Call before
   * removing them, so an interruption never releases the others.
   */
  async failDependents(leaving: readonly Command[]): Promise<void> {
    const lost = this.lostWith(leaving);
    if (!lost.size) return;
    const leavingIds = new Set(leaving.map(({ id }) => id));
    const { sendingIds } = this.queue.getSnapshot();
    for (const command of this.queue.list()) {
      if (leavingIds.has(command.id) || sendingIds.includes(command.id)) {
        continue;
      }
      const record = missingRecord(command, lost);
      if (record) await this.fail(command, record);
    }
  }

  /** The record that keeps a failed command from being sent, if any. */
  of({ lastError }: Command): CommandSubject | undefined {
    const missing = lastError?.missing;
    return missing && !this.serverIds.has(missing) ? missing : undefined;
  }

  /** Whether content with this subject and these dependencies names a record. */
  names(
    record: CommandSubject,
    { subject, dependsOn }: Pick<Command, 'subject' | 'dependsOn'>,
  ): boolean {
    const key = subjectKey(record);
    return [...(subject ? [subject] : []), ...(dependsOn ?? [])].some(
      (named) => subjectKey(named) === key,
    );
  }

  /** The records whose only source of a server ID is among the commands. */
  private lostWith(
    leaving: readonly Command[],
  ): ReadonlyMap<string, LostRecord> {
    const lost = new Map<string, LostRecord>();
    for (const command of leaving) {
      const { subject, sequence } = command;
      if (!subject || !this.bringsId(command)) continue;
      const key = subjectKey(subject);
      const known = lost.get(key);
      if (!known || sequence < known.sequence) {
        lost.set(key, { record: subject, sequence });
      }
    }
    if (!lost.size) return lost;
    const leavingIds = new Set(leaving.map(({ id }) => id));
    for (const command of this.queue.list()) {
      if (
        command.subject &&
        !leavingIds.has(command.id) &&
        this.bringsId(command)
      ) {
        lost.delete(subjectKey(command.subject));
      }
    }
    return lost;
  }

  private bringsId({ type, subject }: Command): boolean {
    return (
      subject !== undefined &&
      this.registry.resolve(type)?.serverId !== undefined &&
      !this.serverIds.has(subject)
    );
  }

  private async fail(command: Command, missing: CommandSubject): Promise<void> {
    const error = new CommandDependencyError(command.id, command.type, missing);
    await this.queue.update(command.id, {
      status: 'failed',
      lastError: {
        name: error.name,
        message: error.message,
        kind: 'dependency',
        missing,
      },
      nextAttemptAt: undefined,
    });
    this.callers.reject(command.id, error);
    this.emit({
      type: 'failed',
      command: this.queue.get(command.id) ?? command,
      error,
    });
  }
}

/**
 * The lost record that a command waited for. One written before the command
 * that left never waited for it: the record may already exist.
 */
function missingRecord(
  { subject, dependsOn, sequence }: Command,
  lost: ReadonlyMap<string, LostRecord>,
): CommandSubject | undefined {
  const own = subject && lost.get(subjectKey(subject));
  if (own && sequence > own.sequence) return own.record;
  for (const dependency of dependsOn ?? []) {
    const found = lost.get(subjectKey(dependency));
    if (found && dependency.upTo >= found.sequence) return found.record;
  }
  return undefined;
}
