import type { Command } from '../../commands/command';
import { subjectKey } from '../../commands/command-subject';

type EarlierDependent = Readonly<{ sequence: number; upTo: number }>;

/**
 * Tells whether a command is needed by others, while a queue is read from the
 * tail and some of its commands leave.
 *
 * @remarks
 * Keeps one number per record instead of its dependents, so each question
 * takes constant time however many commands share the record. Ask in
 * descending sequence.
 */
export class DependentTracker {
  /** Per record, the last sequence that a command already read waits for. */
  private readonly reach = new Map<string, number>();
  /**
   * Per record, the dependents that may wait for a command after them, as an
   * edited one does. Each `upTo` is the highest up to that entry.
   */
  private readonly earlier = new Map<string, EarlierDependent[]>();

  /** `commands` in sequence order. The ones after `index` stay in the queue. */
  constructor(commands: readonly Command[], index: number) {
    for (const { sequence, dependsOn } of commands) {
      if (!dependsOn || dependsOn.upTo < sequence) continue;
      for (const subject of dependsOn.subjects) {
        const key = subjectKey(subject);
        const known = this.earlier.get(key) ?? [];
        const upTo = Math.max(known.at(-1)?.upTo ?? 0, dependsOn.upTo);
        known.push({ sequence, upTo });
        this.earlier.set(key, known);
      }
    }
    for (const command of commands.slice(index + 1)) this.stays(command);
  }

  /** Records that a command read from the tail stays in the queue. */
  stays({ dependsOn }: Command): void {
    for (const subject of dependsOn?.subjects ?? []) {
      const key = subjectKey(subject);
      this.reach.set(key, Math.max(this.reach.get(key) ?? 0, dependsOn!.upTo));
    }
  }

  /** Whether a command that stays, or was not read yet, waits for this one. */
  isNeeded({ subject, sequence }: Command): boolean {
    if (!subject) return false;
    const key = subjectKey(subject);
    if ((this.reach.get(key) ?? 0) >= sequence) return true;
    const earlier = this.earlier.get(key) ?? [];
    // Already read: those that stayed are in `reach`.
    while (earlier.length && earlier.at(-1)!.sequence >= sequence) {
      earlier.pop();
    }
    return (earlier.at(-1)?.upTo ?? 0) >= sequence;
  }
}
