import type { Command } from '../commands/command';
import { serializeRecord } from '../storage/offline-storage';

import type { CommandDefinition } from './command-registry';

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

/** How a stored command compares with its type's declaration. */
export type MigrationPlan =
  | { status: 'current' }
  | { status: 'newer' }
  | {
      status: 'migrated';
      type: string;
      payload: unknown;
      fromType: string;
      from: number;
      version: number;
    };

/** Payload format of a stored command. Records without the field are version 1. */
export const commandVersion = (command: Command): number =>
  command.version ?? 1;

/** Current payload format declared for a type. */
export const definitionVersion = (definition: CommandDefinition): number =>
  definition.version ?? 1;

/**
 * Converts a stored command to its type's current name and version.
 *
 * @remarks
 * Pure: it neither reads nor writes storage. A command stored under a former
 * name takes the definition's type, and its version continues in that type's
 * chain. Runs the declared steps in order and throws {@link CommandMigrationError} when a step is missing, throws,
 * returns a promise or returns a value that is not JSON.
 */
export class CommandMigrator {
  plan(command: Command, definition: CommandDefinition): MigrationPlan {
    const from = commandVersion(command);
    const target = definitionVersion(definition);
    if (from > target) return { status: 'newer' };
    if (from === target && command.type === definition.type) {
      return { status: 'current' };
    }

    let payload = command.payload;
    for (let version = from; version < target; version += 1) {
      payload = this.step(command, definition, version, payload);
    }
    return {
      status: 'migrated',
      type: definition.type,
      payload,
      fromType: command.type,
      from,
      version: target,
    };
  }

  private step(
    command: Command,
    definition: CommandDefinition,
    version: number,
    payload: unknown,
  ): unknown {
    const migrate = definition.migrate?.[version] as
      ((payload: unknown) => unknown) | undefined;
    const fail = (reason: string, cause?: unknown) =>
      new CommandMigrationError(
        command.id,
        commandVersion(command),
        `Offline command "${command.id}" of type "${command.type}" cannot migrate from version ${version}: ${reason}.`,
        cause === undefined ? undefined : { cause },
      );
    if (typeof migrate !== 'function') {
      throw fail('no migration is declared');
    }
    let result: unknown;
    try {
      result = migrate(payload);
    } catch (error) {
      throw fail(error instanceof Error ? error.message : String(error), error);
    }
    if (
      typeof (result as PromiseLike<unknown> | undefined)?.then === 'function'
    ) {
      throw fail('migrations must be synchronous');
    }
    try {
      return JSON.parse(serializeRecord(result)) as unknown;
    } catch (error) {
      throw fail('the result is not JSON', error);
    }
  }
}
