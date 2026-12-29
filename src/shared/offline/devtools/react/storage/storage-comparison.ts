import type { Command } from '../../../commands/command';

/** What the comparison looks at: identity, status, attempts and lane. */
const fingerprint = (commands: readonly Command[]) =>
  JSON.stringify(
    commands.map(({ id, status, attempts, lane }) => [
      id,
      status,
      attempts,
      lane,
    ]),
  );

/** Whether the stored records match the queue in memory, in the same order. */
export const matchesQueue = (
  stored: readonly Command[],
  queue: readonly Command[],
) => fingerprint(stored) === fingerprint(queue);
