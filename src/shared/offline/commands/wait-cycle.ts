import type { Command, CommandDependency } from './command';
import type { HasServerId } from './command-dependencies';
import { subjectKey } from './command-subject';

/**
 * Whether a command, with the lane and dependencies given, would end up
 * waiting for itself.
 *
 * @remarks
 * By lanes, a command waits for the ones before it in its lane and for the
 * writes about the records it depends on. `commands` is the queue in sequence
 * order, where the command may still have its previous content.
 */
export function waitsForItself(
  command: Command,
  commands: readonly Command[],
  hasServerId: HasServerId = () => false,
): boolean {
  if (!command.dependsOn?.length) return false;
  const previousInLane = new Map<string, Command>();
  const lastOfLane = new Map<string | null, Command>();
  const bySubject = new Map<string, Command[]>();
  for (const entry of commands) {
    const lane = entry.lane ?? null;
    const previous = lastOfLane.get(lane);
    if (previous) previousInLane.set(entry.id, previous);
    lastOfLane.set(lane, entry);
    if (!entry.subject || hasServerId(entry.subject)) continue;
    const key = subjectKey(entry.subject);
    const known = bySubject.get(key);
    if (known) known.push(entry);
    else bySubject.set(key, [entry]);
  }

  const pending: Command[] = [];
  /** Per record, the last sequence already followed. */
  const followed = new Map<string, number>();
  const follow = (dependencies: readonly CommandDependency[] = []) => {
    for (const dependency of dependencies) {
      const key = subjectKey(dependency);
      const from = followed.get(key) ?? 0;
      if (dependency.upTo <= from) continue;
      followed.set(key, dependency.upTo);
      for (const entry of bySubject.get(key) ?? []) {
        if (entry.sequence > from && entry.sequence <= dependency.upTo) {
          pending.push(entry);
        }
      }
    }
  };

  const visited = new Set<string>();
  follow(command.dependsOn);
  for (let entry = pending.pop(); entry; entry = pending.pop()) {
    if (entry.id === command.id) return true;
    if (visited.has(entry.id)) continue;
    visited.add(entry.id);
    const previous = previousInLane.get(entry.id);
    if (previous) pending.push(previous);
    follow(entry.dependsOn);
  }
  return false;
}
