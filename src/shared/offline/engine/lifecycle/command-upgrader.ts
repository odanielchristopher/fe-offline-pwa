import type { Command } from '../../commands/command';
import { selectDependencies } from '../../commands/command-dependencies';
import type { CommandQueue } from '../../commands/command-queue';
import { selectAddress } from '../../commands/command-subject';
import { declaresLane, type CommandRegistry } from '../command-registry';
import type { CommandSelectors } from '../command-selectors';
import type { EngineEvent } from '../engine-events';
import type { PendingCallers } from '../pending-callers';

import { CommandMigrator } from './command-migrator';

/** What a command upgrader reads, changes and reports to. */
export type CommandUpgraderOptions = Readonly<{
  queue: CommandQueue;
  registry: CommandRegistry;
  selectors: CommandSelectors;
  callers: PendingCallers;
  emit: (event: EngineEvent) => void;
}>;

/**
 * Brings stored commands to the format the running code declares.
 *
 * @remarks
 * Runs inside the engine's operation queue; the engine wraps the calls.
 */
export class CommandUpgrader {
  private readonly queue: CommandQueue;
  private readonly registry: CommandRegistry;
  private readonly selectors: CommandSelectors;
  private readonly callers: PendingCallers;
  private readonly emit: (event: EngineEvent) => void;
  private readonly migrator = new CommandMigrator();

  constructor(options: CommandUpgraderOptions) {
    this.queue = options.queue;
    this.registry = options.registry;
    this.selectors = options.selectors;
    this.callers = options.callers;
    this.emit = options.emit;
  }

  /** Upgrades every stored command declared, now or formerly, as `type`. */
  async upgradeType(type: string): Promise<void> {
    for (const command of this.queue.list()) {
      if (this.registry.resolve(command.type)?.type === type) {
        await this.upgrade(command);
      }
    }
  }

  /**
   * Brings a stored command to its declared format: renames a former type,
   * migrates the payload, then fills the subject, lane and dependencies it
   * lacks.
   *
   * @remarks
   * A step that throws fails only this command.
   */
  async upgrade(stored: Command): Promise<void> {
    const definition = this.registry.resolve(stored.type);
    if (!definition) return;
    try {
      const plan = this.migrator.plan(stored, definition);
      if (plan.status === 'newer') return;
      if (plan.status === 'migrated') {
        await this.queue.rewrite(stored.id, plan);
        const command = this.queue.get(stored.id);
        if (command) {
          this.emit({
            type: 'migrated',
            command,
            fromType: plan.fromType,
            fromVersion: plan.from,
          });
        }
      }
      const command = this.queue.get(stored.id);
      if (command) await this.fillMissing(command);
    } catch (error) {
      await this.failUpgrade(stored, error);
    }
  }

  /** Keeps a command that cannot be upgraded as a visible terminal failure. */
  private async failUpgrade(command: Command, error: unknown): Promise<void> {
    const { name, message } =
      error instanceof Error ? error : new Error(String(error));
    await this.queue.update(command.id, {
      status: 'failed',
      lastError: { name, message, kind: 'permanent' },
      nextAttemptAt: undefined,
    });
    this.callers.reject(command.id, error);
    this.emit({
      type: 'failed',
      command: this.queue.get(command.id) ?? command,
      error,
    });
  }

  private async fillMissing(command: Command): Promise<void> {
    const definition = this.registry.get(command.type);
    if (!definition) return;
    const { id, payload, sequence } = command;
    const lacksSubject = definition.subject && !command.subject;
    const lacksLane = declaresLane(definition) && command.lane === undefined;
    const address =
      lacksSubject || lacksLane
        ? selectAddress(payload, id, this.selectors.address(definition))
        : undefined;
    const selector = this.selectors.dependencies(definition);
    const dependsOn =
      selector && !command.dependsOn
        ? selectDependencies(
            payload,
            {
              id,
              subject: command.subject ?? address?.subject,
              upTo: sequence - 1,
            },
            selector,
          )
        : undefined;
    if (!address && !dependsOn) return;
    await this.queue.assignMissing(id, {
      ...address,
      ...(dependsOn ? { dependsOn } : {}),
    });
  }
}
