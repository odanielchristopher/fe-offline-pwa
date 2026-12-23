import { positiveInteger } from '../shared/positive-integer';

import { warnInDevelopment } from './development-warning';

/** Stable identity passed to an executing command. */
export type CommandContext = Readonly<{ commandId: string }>;

/**
 * Converts payloads of older versions, keyed by the version each step reads.
 *
 * @remarks
 * `migrate[n]` turns a version `n` payload into version `n + 1`. Steps are
 * pure and synchronous, from JSON to JSON.
 */
export type CommandMigrations = Readonly<
  Record<number, (payload: never) => unknown>
>;

/** The sole declaration of a stable command type and its execution function. */
export type CommandDefinition<P = unknown, R = unknown> = {
  type: string;
  /** Current payload format. Defaults to 1. */
  version?: number;
  /** Steps from each older version to the next one. */
  migrate?: CommandMigrations;
  lane?: (payload: P, context: CommandContext) => string;
  execute: (payload: P, context: CommandContext) => R | Promise<R>;
};

/** Holds the first declaration of each type and reports new registrations. */
export class CommandRegistry {
  private readonly definitions = new Map<string, CommandDefinition>();
  private readonly onRegistered: (type: string) => void;

  constructor(onRegistered: (type: string) => void) {
    this.onRegistered = onRegistered;
  }

  define<P, R>(definition: CommandDefinition<P, R>): void {
    const version = positiveInteger(
      definition.version ?? 1,
      `Version of offline command type "${definition.type}"`,
    );
    const existing = this.get(definition.type);
    if (existing) {
      if (existing.execute !== definition.execute) {
        warnInDevelopment(
          `Offline command type "${definition.type}" is already defined with a different execute function.`,
        );
      }
      return;
    }
    const missing = Array.from(
      { length: version - 1 },
      (_, index) => index + 1,
    ).filter((from) => typeof definition.migrate?.[from] !== 'function');
    if (missing.length) {
      warnInDevelopment(
        `Offline command type "${definition.type}" has no migration from version ${missing.join(', ')}. Commands stored in those versions will fail.`,
      );
    }
    this.definitions.set(definition.type, definition as CommandDefinition);
    this.onRegistered(definition.type);
  }

  get(type: string): CommandDefinition | undefined {
    return this.definitions.get(type);
  }
}
