/** Errors the engine records on commands or delivers to waiting senders. */

/** Rejection delivered to a sender when its queued command is discarded. */
export class CommandDiscardedError extends Error {
  readonly commandId: string;

  constructor(commandId: string) {
    super(`Offline command "${commandId}" was discarded.`);
    this.name = 'CommandDiscardedError';
    this.commandId = commandId;
  }
}

/** Terminal failure recorded for a stored command of a retired type. */
export class CommandRetiredError extends Error {
  readonly commandId: string;

  constructor(commandId: string, type: string) {
    super(`Offline command "${commandId}" has the retired type "${type}".`);
    this.name = 'CommandRetiredError';
    this.commandId = commandId;
  }
}

/** Rejection for a sender whose command belongs to an owner who left. */
export class CommandOwnerChangedError extends Error {
  readonly commandId: string;

  constructor(commandId: string) {
    super(
      `Offline command "${commandId}" belongs to an owner who is no longer current.`,
    );
    this.name = 'CommandOwnerChangedError';
    this.commandId = commandId;
  }
}

/** Rejection recorded when a stored payload cannot reach the current version. */
export class CommandMigrationError extends Error {
  readonly commandId: string;
  readonly fromVersion: number;

  constructor(
    commandId: string,
    fromVersion: number,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'CommandMigrationError';
    this.commandId = commandId;
    this.fromVersion = fromVersion;
  }
}

/** Rejection for a command that outlived its validity. */
export class CommandExpiredError extends Error {
  readonly commandId: string;

  constructor(commandId: string, type: string) {
    super(`Offline command "${commandId}" of type "${type}" has expired.`);
    this.name = 'CommandExpiredError';
    this.commandId = commandId;
  }
}
