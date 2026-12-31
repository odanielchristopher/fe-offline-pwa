import type { Command } from '../../commands/command';
import type { CommandQueue } from '../../commands/command-queue';
import {
  checkSubject,
  filterBySubject,
  subjectKey,
} from '../../commands/command-subject';
import type { CommandRegistry, ResolveId } from '../command-registry';
import { warnInDevelopment } from '../development-warning';

import type { ServerIds } from './server-ids';

/** The ID conversion of one command while it is sent. */
export type SendIds = Readonly<{
  resolveId: ResolveId;
  /** Warns about records with a server ID that the handler did not convert. */
  warnUnconverted: () => void;
}>;

/** What an ID resolver reads. */
export type IdResolverOptions = Readonly<{
  serverIds: Pick<ServerIds, 'find'>;
  queue: Pick<CommandQueue, 'list'>;
  registry: Pick<CommandRegistry, 'resolve'>;
  order: 'fifo' | 'lanes';
}>;

/**
 * Converts IDs of this device into the server's.
 *
 * @remarks
 * The stored payload keeps the ID it was written with. Only the handler knows
 * where the IDs are in it, so it asks for each one.
 */
export class IdResolver {
  private readonly serverIds: IdResolverOptions['serverIds'];
  private readonly queue: IdResolverOptions['queue'];
  private readonly registry: IdResolverOptions['registry'];
  private readonly order: 'fifo' | 'lanes';

  constructor(options: IdResolverOptions) {
    this.serverIds = options.serverIds;
    this.queue = options.queue;
    this.registry = options.registry;
    this.order = options.order;
  }

  /** The server's ID, or the given one while the server's is unknown. */
  readonly resolve: ResolveId = (entity, id) =>
    this.serverIds.find(checkSubject({ entity, id })) ?? id;

  /**
   * The conversion for one command about to be sent. There, an ID that a
   * queued command will still bring throws instead of reaching the server.
   */
  forSend(command: Command): SendIds {
    const converted = new Set<string>();
    const mentioned = [
      ...(command.subject ? [command.subject] : []),
      ...(command.dependsOn ?? []),
    ];
    // Known before the send: the handler had how to convert them.
    const expected = mentioned.flatMap((record) => {
      const serverId = this.serverIds.find(record);
      return serverId === undefined || serverId === record.id
        ? []
        : [{ ...record, serverId }];
    });
    return {
      resolveId: (entity, id) => {
        const record = checkSubject({ entity, id });
        const key = subjectKey(record);
        converted.add(key);
        const serverId = this.serverIds.find(record);
        if (serverId !== undefined) return serverId;
        // The order already released the records the command declares, so what
        // is still queued about them was written later.
        if (!mentioned.some((entry) => subjectKey(entry) === key)) {
          this.assertNotPending(command, entity, id);
        }
        return id;
      },
      warnUnconverted: () => {
        for (const { entity, id, serverId } of expected) {
          if (converted.has(subjectKey({ entity, id }))) continue;
          warnInDevelopment(
            `Offline command type "${command.type}" was sent without converting ${entity} "${id}", whose server ID is "${serverId}". Call resolveId("${entity}", id) in its handler.`,
          );
        }
      },
    };
  }

  /** Throws when a queued command will still bring the record's server ID. */
  private assertNotPending(command: Command, entity: string, id: string): void {
    // In FIFO, what is still queued entered after the command being sent.
    if (this.order === 'fifo') return;
    const source = filterBySubject(this.queue.list(), { entity, id }).find(
      (queued) =>
        queued.id !== command.id &&
        this.registry.resolve(queued.type)?.serverId !== undefined,
    );
    if (source) {
      throw new Error(
        [
          `Offline command type "${command.type}" cannot resolve ${entity} "${id}". Command "${source.id}" of type "${source.type}" is still queued and may bring its server ID.`,
          '',
          `Is the ${entity} declared in the dependsOn of "${command.type}"?`,
          `  dependsOn: (payload) => [{ entity: '${entity}', id: /* its ID in the payload */ }]`,
          '',
          'The engine cannot tell which case this is, and the declaration solves both:',
          `- "${id}" is a temporary ID: the command waits for the server ID.`,
          `- "${id}" is already the server ID: the command goes after the queued write and keeps the ID.`,
        ].join('\n'),
      );
    }
  }
}
