import { serializeRecord } from '../storage/offline-storage';

import type { Command, CommandPatch } from './command';
import {
  selectDependencies,
  type DependencySelector,
} from './command-dependencies';
import {
  selectAddress,
  type AddressSelectors,
  type CommandAddress,
} from './command-subject';

/** Identity, order and format of a new command. */
export type NewCommandFields<P> = AddressSelectors<P> &
  Readonly<{
    id: string;
    sequence: number;
    createdAt: number;
    /** Payload format version. Defaults to 1. */
    version?: number;
    /** The records the command depends on. */
    dependsOn?: DependencySelector<P>;
  }>;

/** Format and payload that replace a stored command's own. */
export type CommandRewrite = Readonly<{
  type: string;
  payload: unknown;
  version: number;
}>;

/**
 * Serializes a payload as it will be stored.
 *
 * @remarks
 * Called when the command is requested, so later changes to the caller's
 * object do not reach the queue, and a payload that is not JSON rejects early.
 */
export function encodePayload(payload: unknown): string {
  return serializeRecord({ payload });
}

/** Reads a payload encoded by {@link encodePayload}. */
export function decodePayload<P>(encodedPayload: string): P {
  return (JSON.parse(encodedPayload) as { payload: P }).payload;
}

/** Builds a pending command from a payload encoded by {@link encodePayload}. */
export function createCommand<P>(
  type: string,
  encodedPayload: string,
  fields: NewCommandFields<P>,
): Command<P> {
  const payload = decodePayload<P>(encodedPayload);
  const address = selectAddress(payload, fields.id, fields);
  const dependsOn =
    fields.dependsOn &&
    selectDependencies(
      payload,
      { id: fields.id, subject: address.subject, upTo: fields.sequence - 1 },
      fields.dependsOn,
    );
  return {
    id: fields.id,
    type,
    payload,
    ...address,
    ...(dependsOn ? { dependsOn } : {}),
    status: 'pending',
    attempts: 0,
    createdAt: fields.createdAt,
    sequence: fields.sequence,
    version: fields.version ?? 1,
  };
}

/** Applies a patch, leaving out the optional fields it clears. */
export function applyPatch(command: Command, patch: CommandPatch): Command {
  const patched = { ...command, ...patch };
  if (patched.lastError === undefined) {
    delete patched.lastError;
  }
  if (patched.nextAttemptAt === undefined) {
    delete patched.nextAttemptAt;
  }
  return patched;
}

/** Content that replaces a command's own, and when it was written. */
export type CommandEdit = Readonly<{
  payload: unknown;
  createdAt: number;
  /** Fills the subject and lane only when the command lacks them. */
  address: CommandAddress;
  /** What the new content depends on. Absent, it depends on nothing. */
  dependsOn?: Command['dependsOn'];
}>;

/**
 * The command with new content, pending and without the outcome of the
 * previous one. It keeps its sequence, subject and lane.
 *
 * @remarks
 * With another `id`, it becomes a command never sent that supersedes the
 * previous one.
 */
export function editCommand(
  command: Command,
  edit: CommandEdit,
  id = command.id,
): Command {
  const edited = {
    ...edit.address,
    ...command,
    ...(id === command.id ? {} : { id, attempts: 0, supersedes: command.id }),
    payload: edit.payload,
    createdAt: edit.createdAt,
    status: 'pending' as const,
    dependsOn: edit.dependsOn,
  };
  if (!edited.dependsOn) delete edited.dependsOn;
  delete edited.lastError;
  delete edited.nextAttemptAt;
  delete edited.retryAttempts;
  return edited;
}

/**
 * Leaves out the records replaced by another one, which stay in storage when
 * the page closes, or a deletion fails, in the middle of an edit.
 */
export function withoutSuperseded(commands: readonly Command[]): Command[] {
  const superseded = new Set(commands.map(({ supersedes }) => supersedes));
  return commands.filter(({ id }) => !superseded.has(id));
}

/**
 * The command with a new type, payload and version, keeping its identity, or
 * `undefined` when it already has this type and a version at or above it.
 */
export function rewriteCommand(
  command: Command,
  changes: CommandRewrite,
): Command | undefined {
  if (
    command.type === changes.type &&
    (command.version ?? 1) >= changes.version
  ) {
    return undefined;
  }
  return {
    ...command,
    type: changes.type,
    payload: JSON.parse(serializeRecord(changes.payload)) as unknown,
    version: changes.version,
  };
}
