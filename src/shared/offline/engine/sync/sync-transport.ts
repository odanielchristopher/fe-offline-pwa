import type { Command } from '../../commands/command';
import type { CommandDefinition } from '../command-registry';

/** A selected command and its registered handler. */
export type SyncDispatch = Readonly<{
  command: Command;
  execute: CommandDefinition['execute'];
}>;

/** Outcome identified by the persistent command ID. */
export type SyncResult =
  | { id: string; status: 'success'; result: unknown }
  | { id: string; status: 'error'; error: unknown };

/** Strategy for sending one request at a time. */
export abstract class SyncTransport {
  abstract readonly limit: number;
  abstract send(items: readonly SyncDispatch[]): Promise<readonly SyncResult[]>;
}

/** Sends one command through its registered handler. */
export class SingleCommandTransport extends SyncTransport {
  readonly limit = 1;

  async send([item]: readonly SyncDispatch[]): Promise<readonly SyncResult[]> {
    const { command, execute } = item;
    try {
      const result = await execute(command.payload, { commandId: command.id });
      return [{ id: command.id, status: 'success', result }];
    } catch (error) {
      return [{ id: command.id, status: 'error', error }];
    }
  }
}

/** Delegates a batch of eligible commands to a consumer-provided API. */
export class BatchSyncTransport extends SyncTransport {
  readonly limit: number;
  private readonly submit: (
    commands: readonly Command[],
  ) => Promise<readonly SyncResult[]>;

  constructor(
    submit: (commands: readonly Command[]) => Promise<readonly SyncResult[]>,
    limit = 10,
  ) {
    super();
    if (!Number.isSafeInteger(limit) || limit < 1) {
      throw new RangeError('A batch limit must be a positive integer.');
    }
    this.limit = limit;
    this.submit = submit;
  }

  send(items: readonly SyncDispatch[]): Promise<readonly SyncResult[]> {
    return this.submit(items.map(({ command }) => command));
  }
}
