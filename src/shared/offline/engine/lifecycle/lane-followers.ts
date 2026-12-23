import type { Command } from '../../commands/command';

/**
 * Whether a command after `command` shares its effective lane.
 *
 * @remarks
 * In FIFO order every command shares the single lane. In lanes order, a later
 * command that still waits for its handler has no lane yet and may join any,
 * so it counts as a follower.
 */
export function hasLaneFollowers(
  command: Command,
  commands: readonly Command[],
  order: 'fifo' | 'lanes',
  canHandle: (command: Command) => boolean,
): boolean {
  const lane = (entry: Command) =>
    order === 'lanes' ? (entry.lane ?? null) : null;
  return commands.some(
    (entry) =>
      entry.sequence > command.sequence &&
      (lane(entry) === lane(command) ||
        (order === 'lanes' && entry.lane === undefined && !canHandle(entry))),
  );
}
