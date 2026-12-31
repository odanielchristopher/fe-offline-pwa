import type { CommandSubject } from '../commands/command';
import type { DependencySelector } from '../commands/command-dependencies';
import type { AddressSelectors } from '../commands/command-subject';
import { positiveInteger } from '../shared/positive-integer';

import { warnInDevelopment } from './development-warning';
import {
  validateExpiry,
  type ExpiryPolicy,
} from './lifecycle/expiry-evaluator';

/** Stable identity passed to an executing command. */
export type CommandContext = Readonly<{ commandId: string }>;

/**
 * Converts the ID of a record into the server's. Returns the same ID while the
 * server's is unknown.
 */
export type ResolveId = (entity: string, id: string) => string;

/** What a handler receives besides the payload. */
export type CommandSendContext = CommandContext &
  Readonly<{
    /**
     * Converts the IDs in the payload before calling the server. Throws when a
     * queued command will still bring the ID and the type does not declare the
     * record in `dependsOn`.
     */
    resolveId: ResolveId;
  }>;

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

/**
 * How a write joins a command of the same type and subject never sent.
 *
 * @remarks
 * `latest` keeps the newest payload. A function, pure and synchronous, returns
 * the final payload, or `undefined` to keep both writes: the search then goes
 * on to the commands before `previous`, so `next` may be sent ahead of it.
 */
export type CommandCompaction<P = unknown> =
  'latest' | ((previous: P, next: P) => P | undefined);

/** The sole declaration of a stable command type and its execution function. */
export type CommandDefinition<P = unknown, R = unknown> = {
  type: string;
  /** Current payload format. Defaults to 1. */
  version?: number;
  /** Steps from each older version to the next one. */
  migrate?: CommandMigrations;
  /** Former names of this type. Their stored commands are rewritten as this type. */
  replaces?: readonly string[];
  /** Validity of this type's commands. Overrides the engine's policy. */
  expiry?: ExpiryPolicy;
  /** The entity a command changes. Its lane, unless `lane` is declared. */
  subject?: (payload: P, context: CommandContext) => CommandSubject;
  /** The lane of a command, when its order does not follow the subject. */
  lane?: (payload: P, context: CommandContext) => string;
  /**
   * The records a command refers to. With `sync.order: 'lanes'`, it waits for
   * the writes about them that were queued when its content was written.
   */
  dependsOn?: (
    payload: P,
    context: CommandContext,
  ) => readonly CommandSubject[];
  /**
   * The server's ID of the subject, read from the response. Needs `subject`.
   * Declare it when the server creates the ID, or confirms the device's.
   */
  serverId?: (response: R) => string;
  /**
   * Joins repeated writes about a subject while they wait. Needs `subject`.
   * Without it, every command is kept.
   */
  compact?: CommandCompaction<P>;
  execute: (payload: P, context: CommandSendContext) => R | Promise<R>;
};

/** The definition's subject and lane selectors, by command ID. */
export function addressSelectors({
  subject,
  lane,
}: Pick<CommandDefinition, 'subject' | 'lane'>): AddressSelectors {
  return {
    subject:
      subject && ((payload, commandId) => subject(payload, { commandId })),
    lane: lane && ((payload, commandId) => lane(payload, { commandId })),
  };
}

/** The definition's dependency selector, by command ID. */
export function dependencySelector({
  dependsOn,
}: Pick<CommandDefinition, 'dependsOn'>): DependencySelector | undefined {
  return (
    dependsOn && ((payload, commandId) => dependsOn(payload, { commandId }))
  );
}

/** Whether commands of this type leave the default lane. */
export const declaresLane = ({
  subject,
  lane,
}: Pick<CommandDefinition, 'subject' | 'lane'>): boolean =>
  subject !== undefined || lane !== undefined;

/**
 * Holds the first declaration of each type and reports new registrations.
 *
 * @remarks
 * Resolves former names declared in `replaces` to the type that replaced
 * them. A retired type can be neither declared nor replaced.
 */
export class CommandRegistry {
  private readonly definitions = new Map<string, CommandDefinition>();
  private readonly replacements = new Map<string, string>();
  private readonly retired: ReadonlySet<string>;
  private readonly onRegistered: (type: string) => void;

  constructor(
    onRegistered: (type: string) => void,
    options: { retiredTypes?: Iterable<string> } = {},
  ) {
    this.onRegistered = onRegistered;
    this.retired = new Set(options.retiredTypes);
  }

  define<P, R>(definition: CommandDefinition<P, R>): void {
    const { type } = definition;
    const version = positiveInteger(
      definition.version ?? 1,
      `Version of offline command type "${type}"`,
    );
    for (const name of [type, ...(definition.replaces ?? [])]) {
      if (this.retired.has(name)) {
        throw new Error(
          `Offline command type "${name}" is retired and cannot be declared or replaced.`,
        );
      }
    }
    if (definition.expiry) {
      validateExpiry(
        definition.expiry,
        `Expiry of offline command type "${type}"`,
      );
    }
    for (const field of ['compact', 'serverId'] as const) {
      if (definition[field] && !definition.subject) {
        throw new Error(
          `Offline command type "${type}" declares ${field} without a subject.`,
        );
      }
    }
    if (definition.replaces?.includes(type)) {
      throw new Error(`Offline command type "${type}" cannot replace itself.`);
    }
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
    if (this.replacements.has(type)) {
      warnInDevelopment(
        `Offline command type "${type}" is declared, so it no longer resolves to "${this.replacements.get(type)}".`,
      );
    }
    for (const former of definition.replaces ?? []) {
      const owner = this.definitions.has(former)
        ? former
        : this.replacements.get(former);
      if (owner) {
        warnInDevelopment(
          `Offline command type "${former}" already resolves to "${owner}"; "${type}" does not replace it.`,
        );
      } else {
        this.replacements.set(former, type);
      }
    }
    this.definitions.set(type, definition as CommandDefinition);
    this.onRegistered(type);
  }

  /** The definition declared with exactly this type. */
  get(type: string): CommandDefinition | undefined {
    return this.definitions.get(type);
  }

  /**
   * The definition that handles a stored type: its own, or the one that
   * replaced it.
   */
  resolve(type: string): CommandDefinition | undefined {
    const replacement = this.replacements.get(type);
    return (
      this.definitions.get(type) ??
      (replacement === undefined
        ? undefined
        : this.definitions.get(replacement))
    );
  }

  /** Whether the engine was configured to retire this type. */
  isRetired(type: string): boolean {
    return this.retired.has(type);
  }
}
