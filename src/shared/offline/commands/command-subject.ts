import type { Command, CommandSubject } from './command';

/** Where a command belongs: the entity it changes and its lane. */
export type CommandAddress = Readonly<{
  subject?: CommandSubject;
  lane?: string;
}>;

/** A subject or, without `id`, every subject of an entity. */
export type SubjectFilter = Readonly<{ entity: string; id?: string }>;

/** How a type derives the address of a command from its payload and ID. */
export type AddressSelectors<P = unknown> = Readonly<{
  subject?: (payload: P, id: string) => CommandSubject;
  lane?: (payload: P, id: string) => string;
}>;

/**
 * Derives a command's subject and lane.
 *
 * @remarks
 * Without a lane selector, the lane comes from the subject, so a type does not
 * declare the same record twice. Throws when the subject is not a pair of
 * non-empty strings.
 */
export function selectAddress<P>(
  payload: P,
  id: string,
  selectors: AddressSelectors<P>,
): CommandAddress {
  const subject =
    selectors.subject && checkSubject(selectors.subject(payload, id));
  const lane =
    selectors.lane?.(payload, id) ?? (subject && subjectKey(subject));
  return {
    ...(subject === undefined ? {} : { subject }),
    ...(lane === undefined ? {} : { lane }),
  };
}

/**
 * The commands about a subject, in the order given. Commands without a subject
 * never match.
 */
export function filterBySubject(
  commands: readonly Command[],
  { entity, id }: SubjectFilter,
): readonly Command[] {
  return commands.filter(
    ({ subject }) =>
      subject?.entity === entity && (id === undefined || subject.id === id),
  );
}

/** Whether two addresses name the same subject and lane. */
export function sameAddress(
  left: CommandAddress,
  right: CommandAddress,
): boolean {
  return (
    left.subject?.entity === right.subject?.entity &&
    left.subject?.id === right.subject?.id &&
    left.lane === right.lane
  );
}

/**
 * Text that identifies a subject, also used as its lane. Encoded, so different
 * subjects never share one.
 */
export function subjectKey({ entity, id }: CommandSubject): string {
  return `${encodeURIComponent(entity)}:${encodeURIComponent(id)}`;
}

/**
 * Rejects anything but a pair of non-empty strings, and keeps only the known
 * fields, which are stored with the command.
 */
export function checkSubject(subject: CommandSubject): CommandSubject {
  const { entity, id } = subject ?? {};
  if (typeof entity !== 'string' || typeof id !== 'string' || !entity || !id) {
    throw new TypeError(
      'An offline command subject needs a non-empty string entity and id.',
    );
  }
  return { entity, id };
}
