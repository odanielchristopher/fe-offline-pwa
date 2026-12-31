import type { Command, FailureKind } from '../commands/command';

type Position = Readonly<{ sequence: number; at: number }>;

/** One observed transition of a command, with metadata only. */
export type CommandTransition = Position &
  Readonly<{
    action:
      | 'enqueued'
      | 'compacted'
      | 'edited'
      | 'dispatched'
      | 'completed'
      | 'retry-scheduled'
      | 'failed'
      | 'reopened'
      | 'migrated'
      | 'retired'
      | 'expired'
      | 'discarded';
    commandId: string;
    /** The ID before an edit that gave the command a new one. */
    previousId?: string;
    commandSequence: number;
    commandType: string;
    lane: string | null;
    attempts: number;
    failureKind?: FailureKind;
  }>;

/** The server's ID of a record became known. */
export type ServerIdTransition = Position &
  Readonly<{
    action: 'server-id-assigned';
    entity: string;
    localId: string;
    serverId: string;
  }>;

/** One line of the history, told apart by `action`. */
export type InspectionEvent = CommandTransition | ServerIdTransition;

/**
 * Bounded, session-local list of transitions emitted by the engine.
 *
 * @remarks
 * Keeps metadata only: payloads, results and error messages never enter the
 * history. The oldest entries are dropped beyond the limit.
 */
export class InspectionHistory {
  private readonly limit: number;
  private readonly order: 'fifo' | 'lanes';
  private entries: readonly InspectionEvent[] = [];
  private sequence = 0;

  constructor(order: 'fifo' | 'lanes', limit = 200) {
    this.order = order;
    this.limit = limit;
  }

  /** Returns the same array until a new entry is recorded. */
  list(): readonly InspectionEvent[] {
    return this.entries;
  }

  /** Records a transition of a command. */
  record(
    action: CommandTransition['action'],
    command: Command,
    at: number,
    previousId?: string,
  ): void {
    this.append({
      sequence: ++this.sequence,
      at,
      action,
      commandId: command.id,
      ...(previousId === undefined ? {} : { previousId }),
      commandSequence: command.sequence,
      commandType: command.type,
      lane: this.order === 'lanes' ? (command.lane ?? null) : null,
      attempts: command.attempts,
      failureKind:
        action === 'failed' || action === 'retry-scheduled'
          ? command.lastError?.kind
          : undefined,
    });
  }

  /** Records the server's ID of a record, which no command carries. */
  recordServerId(
    record: Pick<ServerIdTransition, 'entity' | 'localId' | 'serverId'>,
    at: number,
  ): void {
    const { entity, localId, serverId } = record;
    this.append({
      sequence: ++this.sequence,
      at,
      action: 'server-id-assigned',
      entity,
      localId,
      serverId,
    });
  }

  private append(event: InspectionEvent): void {
    this.entries = [...this.entries.slice(1 - this.limit), event];
  }
}
