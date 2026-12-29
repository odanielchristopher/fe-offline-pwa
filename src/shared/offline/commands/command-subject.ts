import type { CommandSubject } from './command';

/** Where a command belongs: the entity it changes and its lane. */
export type CommandAddress = Readonly<{
  subject?: CommandSubject;
  lane?: string;
}>;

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
    selectors.lane?.(payload, id) ?? (subject && subjectLane(subject));
  return {
    ...(subject === undefined ? {} : { subject }),
    ...(lane === undefined ? {} : { lane }),
  };
}

/** The lane of a subject. Encoded, so different subjects never share one. */
function subjectLane({ entity, id }: CommandSubject): string {
  return `${encodeURIComponent(entity)}:${encodeURIComponent(id)}`;
}

/** Keeps only the known fields, which are stored with the command. */
function checkSubject(subject: CommandSubject): CommandSubject {
  const { entity, id } = subject ?? {};
  if (typeof entity !== 'string' || typeof id !== 'string' || !entity || !id) {
    throw new TypeError(
      'An offline command subject needs a non-empty string entity and id.',
    );
  }
  return { entity, id };
}
