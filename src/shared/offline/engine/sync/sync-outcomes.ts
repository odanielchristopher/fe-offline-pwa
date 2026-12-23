import type { EngineEvent } from '../engine-events';
import { CommandDiscardedError } from '../errors';
import type { PendingCallers } from '../pending-callers';

import type { SyncLifecycle } from './sync-engine';

/** The sync engine callbacks that report what happened to each command. */
export type SyncOutcomeCallbacks = Pick<
  SyncLifecycle,
  | 'isAwaited'
  | 'missing'
  | 'dispatched'
  | 'completed'
  | 'failed'
  | 'deferred'
  | 'passCompleted'
  | 'syncError'
>;

/**
 * Turns what the sync engine reports into settled callers and engine events.
 *
 * @remarks
 * The callbacks are bound, so the sync engine can pass them around on their own.
 */
export class SyncOutcomes implements SyncOutcomeCallbacks {
  private readonly callers: PendingCallers;
  private readonly emit: (event: EngineEvent) => void;

  constructor(callers: PendingCallers, emit: (event: EngineEvent) => void) {
    this.callers = callers;
    this.emit = emit;
  }

  /** The callbacks alone, to combine with the engine's other sync hooks. */
  callbacks(): SyncOutcomeCallbacks {
    const { isAwaited, missing, dispatched, completed } = this;
    const { failed, deferred, passCompleted, syncError } = this;
    return {
      isAwaited,
      missing,
      dispatched,
      completed,
      failed,
      deferred,
      passCompleted,
      syncError,
    };
  }

  readonly isAwaited: SyncLifecycle['isAwaited'] = (id) => this.callers.has(id);

  /** A command left the queue before its outcome arrived. */
  readonly missing: SyncLifecycle['missing'] = (id) =>
    this.callers.reject(id, new CommandDiscardedError(id));

  readonly dispatched: SyncLifecycle['dispatched'] = (command, attempt) =>
    this.emit({ type: 'dispatched', command, attempt });

  readonly completed: SyncLifecycle['completed'] = (command, result) => {
    const awaited = this.callers.resolve(command.id, result);
    this.emit({ type: 'completed', command, result, awaited });
  };

  readonly failed: SyncLifecycle['failed'] = (command, error) => {
    this.callers.reject(command.id, error);
    this.emit({ type: 'failed', command, error });
  };

  readonly deferred: SyncLifecycle['deferred'] = (command, error) => {
    if (command.lastError?.kind === 'network') {
      this.emit({ type: 'networkError', command, error });
    }
    this.emit({ type: 'retryScheduled', command, error });
  };

  readonly passCompleted: SyncLifecycle['passCompleted'] = (report) =>
    this.emit({ type: 'syncCompleted', report });

  readonly syncError: SyncLifecycle['syncError'] = (error) =>
    this.emit({ type: 'syncError', error });
}
