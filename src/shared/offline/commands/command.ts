/**
 * Classifications understood by the synchronization policy.
 *
 * @remarks
 * `expired` is recorded by the engine when a command outlives its validity.
 */
export type FailureKind =
  'network' | 'transient' | 'validation' | 'conflict' | 'permanent' | 'expired';

/** Portable error details retained with a command after an unsuccessful attempt. */
export type CommandError = Readonly<{
  name: string;
  message: string;
  kind?: FailureKind;
}>;

/** A semantic write stored as one JSON record. */
export type Command<P = unknown> = Readonly<{
  id: string;
  type: string;
  payload: P;
  status: 'pending' | 'failed';
  attempts: number;
  createdAt: number;
  sequence: number;
  /** Payload format version. Records written before versioning are version 1. */
  version?: number;
  lastError?: CommandError;
  lane?: string;
  retryAttempts?: number;
  nextAttemptAt?: number;
}>;

/** Portions of a stored command that can change after enqueueing. */
export type CommandPatch = Partial<
  Pick<
    Command,
    'status' | 'attempts' | 'lastError' | 'retryAttempts' | 'nextAttemptAt'
  >
>;

/** Stable view of the queue until its records or derived state change. */
export type QueueSnapshot = Readonly<{
  commands: readonly Command[];
  sendingIds: readonly string[];
  /** Pending commands with no definition, or newer than their definition. */
  waitingForHandler: readonly Command[];
}>;

/** Changes observable after the queue publishes its new snapshot. */
export type CommandEvent =
  | { type: 'restored'; commands: readonly Command[] }
  | { type: 'enqueued' | 'updated' | 'removed'; command: Command }
  | { type: 'sending'; id: string | null }
  | { type: 'handlersChanged'; waitingForHandler: readonly Command[] };
