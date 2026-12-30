import type { Command, FailureKind } from '../commands/command';

/** One observed transition, with command metadata only. */
export type InspectionEvent = Readonly<{
  sequence: number;
  at: number;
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

  /** Records a transition. */
  record(
    action: InspectionEvent['action'],
    command: Command,
    at: number,
    previousId?: string,
  ): void {
    this.entries = [
      ...this.entries.slice(1 - this.limit),
      {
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
      },
    ];
  }
}
