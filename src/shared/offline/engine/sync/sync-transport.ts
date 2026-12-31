import type { Command } from '../../commands/command';
import type { CommandDefinition, ResolveId } from '../command-registry';

/** A selected command, its registered handler and its ID conversion. */
export type SyncDispatch = Readonly<{
  command: Command;
  execute: CommandDefinition['execute'];
  /** Same function that a handler receives in its context. */
  resolveId: ResolveId;
}>;

/** A command of a batch. The function is left out when it becomes JSON. */
export type BatchCommand = Command & Readonly<{ resolveId: ResolveId }>;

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
    const { command, execute, resolveId } = item;
    try {
      const result = await execute(command.payload, {
        commandId: command.id,
        resolveId,
      });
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
    commands: readonly BatchCommand[],
  ) => Promise<readonly SyncResult[]>;

  constructor(
    submit: (
      commands: readonly BatchCommand[],
    ) => Promise<readonly SyncResult[]>,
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
    return this.submit(
      items.map(({ command, resolveId }) => ({ ...command, resolveId })),
    );
  }
}
