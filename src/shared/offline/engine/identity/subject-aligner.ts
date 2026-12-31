import type { Command, CommandSubject } from '../../commands/command';
import type { CommandQueue } from '../../commands/command-queue';
import { filterBySubject, subjectKey } from '../../commands/command-subject';

import type { ServerIds } from './server-ids';

/**
 * Moves commands queued with a record's server ID to the subject and lane of
 * its temporary ID.
 *
 * @remarks
 * A lost response lets the person see and edit a record by its server ID while
 * the engine still knows only the temporary one. Once both are known, all its
 * commands share a lane, in their original order. Payloads and sequences do not
 * change. Runs inside the engine's operation queue; the callers wrap it.
 */
export class SubjectAligner {
  private readonly queue: CommandQueue;
  private readonly serverIds: Pick<ServerIds, 'toLocal'>;

  constructor(queue: CommandQueue, serverIds: Pick<ServerIds, 'toLocal'>) {
    this.queue = queue;
    this.serverIds = serverIds;
  }

  /** Aligns the commands queued with one server ID, just learned. */
  async alignRecord(record: CommandSubject): Promise<void> {
    for (const command of filterBySubject(this.queue.list(), record)) {
      await this.align(command);
    }
  }

  /** Aligns one command, storing it only when something changes. */
  async align({ id, subject, lane }: Command): Promise<void> {
    if (!subject) return;
    const local = this.serverIds.toLocal(subject);
    if (local.id === subject.id) return;
    await this.queue.readdress(id, {
      subject: local,
      // A lane the application declared is not derived from the subject.
      lane: lane === subjectKey(subject) ? subjectKey(local) : lane,
    });
  }
}
