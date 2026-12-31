import type { Command, CommandSubject } from '../../commands/command';
import type { CommandQueue } from '../../commands/command-queue';
import {
  checkSubject,
  filterBySubject,
  subjectKey,
} from '../../commands/command-subject';
import type { CommandRegistry, ResolveId } from '../command-registry';
import type { CommandSelectors } from '../command-selectors';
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
  serverIds: Pick<ServerIds, 'find' | 'toLocal'>;
  queue: Pick<CommandQueue, 'list'>;
  registry: Pick<CommandRegistry, 'get' | 'resolve'>;
  selectors: Pick<CommandSelectors, 'named'>;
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
  private readonly selectors: IdResolverOptions['selectors'];
  private readonly order: 'fifo' | 'lanes';

  constructor(options: IdResolverOptions) {
    this.serverIds = options.serverIds;
    this.queue = options.queue;
    this.registry = options.registry;
    this.selectors = options.selectors;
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
    const mentioned = [
      ...(command.subject ? [command.subject] : []),
      ...(command.dependsOn ?? []),
    ];
    const unconverted = this.temporaryIds(command);
    return {
      resolveId: (entity, id) => {
        const record = checkSubject({ entity, id });
        const key = subjectKey(record);
        unconverted.delete(key);
        const serverId = this.serverIds.find(record);
        if (serverId !== undefined) return serverId;
        // It already is the server's.
        if (this.serverIds.toLocal(record).id !== id) return id;
        // The order already released the records the command declares, so what
        // is still queued about them was written later.
        if (!mentioned.some((entry) => subjectKey(entry) === key)) {
          this.assertNotPending(command, entity, id);
        }
        return id;
      },
      warnUnconverted: () => {
        for (const { entity, id, serverId } of unconverted.values()) {
          warnInDevelopment(
            `Offline command type "${command.type}" was sent without converting ${entity} "${id}", whose server ID is "${serverId}". Call resolveId("${entity}", id) in its handler.`,
          );
        }
      },
    };
  }

  /**
   * The records the payload names by a temporary ID whose server ID is already
   * known, by key. The handler has how to convert all of them.
   */
  private temporaryIds({
    id: commandId,
    type,
    payload,
  }: Command): Map<string, CommandSubject & { serverId: string }> {
    const temporary = new Map<string, CommandSubject & { serverId: string }>();
    const definition = this.registry.get(type);
    try {
      for (const record of definition
        ? this.selectors.named(definition, payload, commandId)
        : []) {
        const serverId = this.serverIds.find(record);
        if (serverId !== undefined && serverId !== record.id) {
          temporary.set(subjectKey(record), { ...record, serverId });
        }
      }
    } catch {
      // Only a warning depends on it: a selector that throws stops no send.
    }
    return temporary;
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
