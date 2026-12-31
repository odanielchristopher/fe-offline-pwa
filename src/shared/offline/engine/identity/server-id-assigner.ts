import type { Command } from '../../commands/command';
import type { CommandRegistry } from '../command-registry';
import { warnInDevelopment } from '../development-warning';
import type { EngineEvent } from '../engine-events';

import type { MissingServerIds } from './missing-server-ids';
import type { ServerIds } from './server-ids';
import type { SubjectAligner } from './subject-aligner';

/**
 * Reads the server's ID from the response of a command and stores it.
 *
 * @remarks
 * The server already applied the command, so a response without an ID does
 * not fail it: it warns, and the commands that need the ID fail. A storage failure rejects: the command must stay in the queue, to be
 * sent again with the same ID.
 */
export class ServerIdAssigner {
  private readonly registry: Pick<CommandRegistry, 'get'>;
  private readonly serverIds: ServerIds;
  private readonly aligner: Pick<SubjectAligner, 'alignRecord'>;
  private readonly missing: Pick<MissingServerIds, 'failDependents'>;
  private readonly emit: (event: EngineEvent) => void;

  constructor(
    registry: Pick<CommandRegistry, 'get'>,
    serverIds: ServerIds,
    aligner: Pick<SubjectAligner, 'alignRecord'>,
    missing: Pick<MissingServerIds, 'failDependents'>,
    emit: (event: EngineEvent) => void,
  ) {
    this.registry = registry;
    this.serverIds = serverIds;
    this.aligner = aligner;
    this.missing = missing;
    this.emit = emit;
  }

  /** Call before the command leaves the queue. */
  async assign(command: Command, result: unknown): Promise<void> {
    const { type, subject } = command;
    const select = this.registry.get(type)?.serverId;
    if (!select || !subject) return;
    const label = `${subject.entity} "${subject.id}"`;

    let serverId: unknown;
    try {
      serverId = select(result);
    } catch (error) {
      warnInDevelopment(
        `The serverId function of offline command type "${type}" threw for ${label}, so its server ID is unknown: ${String(error)}`,
      );
      return this.missing.failDependents([command]);
    }
    if (typeof serverId !== 'string' || !serverId) {
      warnInDevelopment(
        `The serverId function of offline command type "${type}" must return a non-empty string. The server ID of ${label} is unknown.`,
      );
      return this.missing.failDependents([command]);
    }

    const known = this.serverIds.find(subject);
    if (known !== undefined) {
      if (known !== serverId) {
        warnInDevelopment(
          `Offline command type "${type}" returned the server ID "${serverId}" for ${label}, which already has "${known}". The first one is kept.`,
        );
      }
      return;
    }
    await this.serverIds.set(subject, serverId);
    if (serverId !== subject.id) {
      await this.aligner.alignRecord({ entity: subject.entity, id: serverId });
      this.emit({
        type: 'serverIdAssigned',
        entity: subject.entity,
        localId: subject.id,
        serverId,
      });
    }
  }
}
