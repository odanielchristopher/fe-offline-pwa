import type { FailureKind } from '../../commands/command';

/**
 * The outcome of one synchronization pass: from its start until no ready work
 * remains.
 *
 * @remarks
 * Lists command IDs by outcome. A command that is retried within the same
 * pass appears once per outcome it reached. Showing the report, and how, is
 * up to the application.
 */
export type SyncReport = Readonly<{
  startedAt: number;
  finishedAt: number;
  /** Accepted by the server and removed from the queue. */
  completed: readonly string[];
  /** Kept pending with a new attempt scheduled. */
  retryScheduled: readonly string[];
  /** Terminal failures, by failure kind. */
  failed: Readonly<Partial<Record<FailureKind, readonly string[]>>>;
  /** Expired at the start of the pass, discarded or failed. */
  expired: readonly string[];
}>;

/** Collects the outcomes of a pass while it runs. */
export class SyncReportBuilder {
  private readonly startedAt: number;
  private readonly outcomes = {
    completed: [] as string[],
    retryScheduled: [] as string[],
    expired: [] as string[],
  };
  private readonly failures: Partial<Record<FailureKind, string[]>> = {};

  constructor(startedAt: number) {
    this.startedAt = startedAt;
  }

  completed(id: string): void {
    this.outcomes.completed.push(id);
  }

  retryScheduled(id: string): void {
    this.outcomes.retryScheduled.push(id);
  }

  failed(id: string, kind: FailureKind): void {
    (this.failures[kind] ??= []).push(id);
  }

  expired(ids: readonly string[]): void {
    this.outcomes.expired.push(...ids);
  }

  build(finishedAt: number): SyncReport {
    return {
      startedAt: this.startedAt,
      finishedAt,
      completed: [...this.outcomes.completed],
      retryScheduled: [...this.outcomes.retryScheduled],
      failed: Object.fromEntries(
        Object.entries(this.failures).map(([kind, ids]) => [kind, [...ids]]),
      ),
      expired: [...this.outcomes.expired],
    };
  }
}
