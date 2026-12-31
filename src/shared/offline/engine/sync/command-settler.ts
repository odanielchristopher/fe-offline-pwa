import type { Command } from '../../commands/command';
import type { CommandQueue } from '../../commands/command-queue';

import type { RetryPolicy } from './retry-policy';
import type { SyncReportBuilder } from './sync-report';
import type { SyncLifecycle, TerminalFailure } from './sync-types';
import type { DispatchOutcome } from './transport-dispatcher';

/** What a command settler changes and reports to. */
export type CommandSettlerOptions = Readonly<{
  queue: CommandQueue;
  retry: RetryPolicy;
  lifecycle: Pick<
    SyncLifecycle,
    'isAwaited' | 'completed' | 'deferred' | 'failed'
  >;
  /** Stores the server's ID that a successful response brings. */
  assignServerId: (command: Command, result: unknown) => Promise<void>;
  /** Fails the commands that need the server ID a removed one would bring. */
  failDependents: (leaving: readonly Command[]) => Promise<void>;
  onTerminalFailure?: (failure: TerminalFailure) => 'retain' | 'remove';
}>;

/**
 * Applies the outcome of a send to its command: removes it on success,
 * schedules another attempt, or keeps it as a terminal failure.
 *
 * @remarks
 * Runs inside the engine's operation queue; the sync engine wraps the calls.
 * The attempt was already counted when the command was sent.
 */
export class CommandSettler {
  private readonly queue: CommandQueue;
  private readonly retry: RetryPolicy;
  private readonly lifecycle: CommandSettlerOptions['lifecycle'];
  private readonly assignServerId: CommandSettlerOptions['assignServerId'];
  private readonly failDependents: CommandSettlerOptions['failDependents'];
  private readonly onTerminalFailure: CommandSettlerOptions['onTerminalFailure'];

  constructor(options: CommandSettlerOptions) {
    this.queue = options.queue;
    this.retry = options.retry;
    this.lifecycle = options.lifecycle;
    this.assignServerId = options.assignServerId;
    this.failDependents = options.failDependents;
    this.onTerminalFailure = options.onTerminalFailure;
  }

  /** Settles one outcome and records it in the pass report, when given. */
  async settle(
    command: Command,
    outcome: DispatchOutcome,
    report?: SyncReportBuilder,
  ): Promise<void> {
    const { queue, lifecycle } = this;
    if (outcome.status === 'success') {
      // First, so an interruption sends the command again instead of losing the
      // ID its dependents need.
      await this.assignServerId(command, outcome.result);
      await queue.remove(command.id);
      report?.completed(command.id);
      lifecycle.completed(command, outcome.result);
      return;
    }

    const { error } = outcome;
    const kind = outcome.kind ?? this.retry.classify(error, command);
    const { retryAttempts, lastError, nextAttemptAt } = this.retry.decide(
      command,
      error,
      kind,
      Date.now(),
    );
    const attempted = { ...command, retryAttempts, lastError };
    if (nextAttemptAt !== undefined) {
      await queue.update(command.id, {
        retryAttempts,
        lastError,
        nextAttemptAt,
      });
      report?.retryScheduled(command.id);
      lifecycle.deferred({ ...attempted, nextAttemptAt }, error);
      return;
    }

    const failed: Command = {
      ...attempted,
      status: 'failed',
      nextAttemptAt: undefined,
    };
    if (
      this.onTerminalFailure?.({
        command: failed,
        kind,
        error,
        awaited: lifecycle.isAwaited(command.id),
      }) === 'remove'
    ) {
      await this.failDependents([command]);
      await queue.remove(command.id);
    } else {
      await queue.update(command.id, {
        status: 'failed',
        retryAttempts,
        lastError,
        nextAttemptAt: undefined,
      });
    }
    report?.failed(command.id, kind);
    lifecycle.failed(failed, error);
  }
}
