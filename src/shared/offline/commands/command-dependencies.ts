import type { Command, CommandDependency, CommandSubject } from './command';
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
  /** Last sequence in the queue now, whose commands a new record waits for. */
  upTo: number;
  /** Dependencies of the content being replaced. Their limits are kept. */
  previous?: readonly CommandDependency[];
}>;

/**
 * Derives the records a command depends on, without repetition.
 *
 * @remarks
 * Its own subject is left out: the lane already orders it. A record that the
 * previous content already named keeps its limit, so editing something else
 * does not make the command wait for newer writes. Throws when the selector
 * does not return a list of subjects.
 */
export function selectDependencies<P>(
  payload: P,
  { id, subject, upTo, previous = [] }: DependencyOwner,
  selector: DependencySelector<P>,
): readonly CommandDependency[] {
  const selected = selector(payload, id);
  if (!Array.isArray(selected)) {
    throw new TypeError(
      'The dependsOn function of an offline command must return a list of subjects.',
    );
  }
  const known = new Map(previous.map((entry) => [subjectKey(entry), entry]));
  const dependencies = new Map<string, CommandDependency>();
  for (const entry of selected as readonly CommandSubject[]) {
    const checked = checkSubject(entry);
    const key = subjectKey(checked);
    dependencies.set(key, known.get(key) ?? { ...checked, upTo });
  }
  if (subject) dependencies.delete(subjectKey(subject));
  return [...dependencies.values()];
}

/**
 * Whether the server's ID of a record is known. Its queued writes then hold no
 * other command back.
 */
export type HasServerId = (record: CommandSubject) => boolean;

const neverKnown: HasServerId = () => false;

/** Whether some command waits for this one to leave the queue. */
export function hasDependents(
  { subject, sequence }: Command,
  commands: readonly Command[],
  hasServerId = neverKnown,
): boolean {
  return (
    subject !== undefined &&
    !hasServerId(subject) &&
    commands.some(({ dependsOn }) =>
      dependsOn?.some(
        ({ entity, id, upTo }) =>
          sequence <= upTo && entity === subject.entity && id === subject.id,
      ),
    )
  );
}

/** The first queued command of each subject that can hold others back. */
export type FirstBySubject = ReadonlyMap<string, Command>;

/** Indexes commands given in sequence order. */
export function firstBySubject(
  commands: readonly Command[],
  hasServerId = neverKnown,
): FirstBySubject {
  const first = new Map<string, Command>();
  for (const command of commands) {
    if (!command.subject) continue;
    const key = subjectKey(command.subject);
    if (first.has(key) || hasServerId(command.subject)) continue;
    first.set(key, command);
  }
  return first;
}

/** The oldest command that holds the given one back, if any. */
export function findBlocker(
  { dependsOn }: Command,
  first: FirstBySubject,
): Command | undefined {
  let blocker: Command | undefined;
  for (const dependency of dependsOn ?? []) {
    const candidate = first.get(subjectKey(dependency));
    if (
      candidate &&
      candidate.sequence <= dependency.upTo &&
      (!blocker || candidate.sequence < blocker.sequence)
    ) {
      blocker = candidate;
    }
  }
  return blocker;
}
