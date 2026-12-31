/**
 * Classifications understood by the synchronization policy.
 *
 * @remarks
 * The engine records `expired` when a command outlives its validity, and
 * `dependency` when it names a record whose server ID will not arrive.
 */
export type FailureKind =
  | 'network'
  | 'transient'
  | 'validation'
  | 'conflict'
  | 'permanent'
  | 'expired'
  | 'dependency';

/** The entity a command changes, such as one inspection. */
export type CommandSubject = Readonly<{ entity: string; id: string }>;

/** Portable error details retained with a command after an unsuccessful attempt. */
export type CommandError = Readonly<{
  name: string;
  message: string;
  kind?: FailureKind;
  /** With `dependency`, the record whose server ID will not arrive. */
  missing?: CommandSubject;
}>;

/** A record a command refers to, and the last of its writes it waits for. */
export type CommandDependency = CommandSubject &
  Readonly<{
    /** Commands with a later sequence do not hold it back. */
    upTo: number;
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
  /** The entity this command changes, when its type declares one. */
  subject?: CommandSubject;
  lane?: string;
  /** What this command waits for, when its type declares dependencies. */
  dependsOn?: readonly CommandDependency[];
  /**
   * ID this command had before an edit gave it a new one. A stored command
   * whose ID appears here was replaced and is no longer in the queue.
   */
  supersedes?: string;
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
  | { type: 'enqueued' | 'removed'; command: Command }
  /** `previousId` is present when the update gave the command a new ID. */
  | { type: 'updated'; command: Command; previousId?: string }
  | { type: 'sending'; id: string | null }
  | { type: 'handlersChanged'; waitingForHandler: readonly Command[] };
