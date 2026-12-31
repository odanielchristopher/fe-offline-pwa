import type { Command, CommandDependencies, CommandSubject } from './command';
import { checkSubject, subjectKey } from './command-subject';

/** How a type names the records a command depends on. */
export type DependencySelector<P = unknown> = (
  payload: P,
  id: string,
) => readonly CommandSubject[];

/** The command the dependencies belong to. */
export type DependencyOwner = Readonly<{
  id: string;
  subject?: CommandSubject;
  /** Last sequence whose commands it waits for. */
  upTo: number;
}>;

/**
 * Derives the records a command depends on, without repetition.
 *
 * @remarks
 * Its own subject is left out: the lane already orders it. Throws when the
 * selector does not return a list of subjects.
 */
export function selectDependencies<P>(
  payload: P,
  { id, subject, upTo }: DependencyOwner,
  selector: DependencySelector<P>,
): CommandDependencies {
  const selected = selector(payload, id);
  if (!Array.isArray(selected)) {
    throw new TypeError(
      'The dependsOn function of an offline command must return a list of subjects.',
    );
  }
  const subjects = new Map(
    (selected as readonly CommandSubject[])
      .map(checkSubject)
      .map((entry) => [subjectKey(entry), entry]),
  );
  if (subject) subjects.delete(subjectKey(subject));
  return { subjects: [...subjects.values()], upTo };
}

/** Whether some command waits for this one to leave the queue. */
export function hasDependents(
  { subject, sequence }: Command,
  commands: readonly Command[],
): boolean {
  return (
    subject !== undefined &&
    commands.some(
      ({ dependsOn }) =>
        dependsOn !== undefined &&
        sequence <= dependsOn.upTo &&
        dependsOn.subjects.some(
          ({ entity, id }) => entity === subject.entity && id === subject.id,
        ),
    )
  );
}

/** The first queued command of each subject. */
export type FirstBySubject = ReadonlyMap<string, Command>;

/** Indexes commands given in sequence order. */
export function firstBySubject(commands: readonly Command[]): FirstBySubject {
  const first = new Map<string, Command>();
  for (const command of commands) {
    if (!command.subject) continue;
    const key = subjectKey(command.subject);
    if (!first.has(key)) first.set(key, command);
  }
  return first;
}

/** The oldest command that holds the given one back, if any. */
export function findBlocker(
  { dependsOn }: Command,
  first: FirstBySubject,
): Command | undefined {
  let blocker: Command | undefined;
  for (const subject of dependsOn?.subjects ?? []) {
    const candidate = first.get(subjectKey(subject));
    if (
      candidate &&
      candidate.sequence <= dependsOn!.upTo &&
      (!blocker || candidate.sequence < blocker.sequence)
    ) {
      blocker = candidate;
    }
  }
  return blocker;
}
