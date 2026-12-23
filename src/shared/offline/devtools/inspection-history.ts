import type { Command, FailureKind } from '../commands/command';

/** One observed transition, with command metadata only. */
export type InspectionEvent = Readonly<{
  sequence: number;
  at: number;
  action:
    | 'enqueued'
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

  /** Records a transition. `attempts` defaults to the command's count. */
  record(
    action: InspectionEvent['action'],
    command: Command,
    at: number,
    attempts = command.attempts,
  ): void {
    this.entries = [
      ...this.entries.slice(1 - this.limit),
      {
        sequence: ++this.sequence,
        at,
        action,
        commandId: command.id,
        commandSequence: command.sequence,
        commandType: command.type,
        lane: this.order === 'lanes' ? (command.lane ?? null) : null,
        attempts,
        failureKind:
          action === 'failed' || action === 'retry-scheduled'
            ? command.lastError?.kind
            : undefined,
      },
    ];
  }
}
