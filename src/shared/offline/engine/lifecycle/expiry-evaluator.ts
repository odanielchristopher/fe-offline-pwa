import type { Command } from '../../commands/command';
import type { HasServerId } from '../../commands/command-dependencies';
import { positiveInteger } from '../../shared/positive-integer';
import type { CommandRegistry } from '../command-registry';

import { DependentTracker } from './dependent-tracker';

/** Maximum age of a pending command and what happens when it is reached. */
export type ExpiryPolicy = Readonly<{
  /** Age counted from `createdAt`, the device clock when the command was stored. */
  maxAgeMs: number;
  /** Removes the command, or keeps it as a terminal failure. */
  action: 'discard' | 'fail';
}>;

/** An expired command and the action that applies to it. */
export type ExpiredCommand = Readonly<{
  command: Command;
  action: ExpiryPolicy['action'];
}>;

/** Commands to expire now and the next moment another one expires. */
export type ExpiryEvaluation = Readonly<{
  expired: readonly ExpiredCommand[];
  nextDeadline: number | null;
}>;

/** Validates a policy given in the engine options or in a definition. */
export function validateExpiry(policy: ExpiryPolicy, label: string): void {
  positiveInteger(policy.maxAgeMs, `${label} maxAgeMs`);
  if (policy.action !== 'discard' && policy.action !== 'fail') {
    throw new RangeError(`${label} action must be "discard" or "fail".`);
  }
}

/**
 * Decides which pending commands have expired and how.
 *
 * @remarks
 * Pure: it reads the queue it is given and the declared policies, and never
 * changes anything. A type's own policy overrides the engine's. Commands being
 * sent and commands that already failed do not expire. An expired command is
 * discarded only when nothing follows it in its lane or depends on it;
 * otherwise it fails, whatever the action, and those commands wait for a
 * decision (ADR-0010, ADR-0016). The
 * queue is read from the tail, so a run of expired commands at the end of a
 * lane is discarded whole.
 */
export class ExpiryEvaluator {
  private readonly registry: CommandRegistry;
  private readonly global: ExpiryPolicy | undefined;
  private readonly order: 'fifo' | 'lanes';
  private readonly hasServerId: HasServerId;

  constructor(
    registry: CommandRegistry,
    global: ExpiryPolicy | undefined,
    order: 'fifo' | 'lanes' = 'fifo',
    hasServerId: HasServerId = () => false,
  ) {
    if (global) validateExpiry(global, 'Offline expiry');
    this.registry = registry;
    this.global = global;
    this.order = order;
    this.hasServerId = hasServerId;
  }

  evaluate(
    commands: readonly Command[],
    sendingIds: readonly string[],
    now: number,
  ): ExpiryEvaluation {
    const expired: ExpiredCommand[] = [];
    const occupied = new Set<string | null>();
    // Built only when some command expired.
    let dependents: DependentTracker | undefined;
    let nextDeadline: number | null = null;

    for (let index = commands.length - 1; index >= 0; index -= 1) {
      const command = commands[index]!;
      const lane = this.order === 'lanes' ? (command.lane ?? null) : null;
      const policy = this.policyFor(command);
      const deadline = policy ? command.createdAt + policy.maxAgeMs : null;
      const eligible =
        policy !== undefined &&
        command.status === 'pending' &&
        !sendingIds.includes(command.id);

      if (eligible && deadline !== null && deadline <= now) {
        dependents ??= new DependentTracker(commands, index);
        const { subject } = command;
        const needed =
          dependents.isNeeded(command) &&
          !(subject && this.hasServerId(subject));
        const action = occupied.has(lane) || needed ? 'fail' : policy.action;
        expired.push({ command, action });
        if (action === 'fail') {
          occupied.add(lane);
          dependents.stays(command);
        }
        continue;
      }
      if (command.status === 'pending' && deadline !== null) {
        nextDeadline = Math.min(nextDeadline ?? deadline, deadline);
      }
      occupied.add(lane);
      dependents?.stays(command);
    }
    return { expired, nextDeadline };
  }

  /**
   * Whether the command's age already reached its validity, whatever its
   * status. A failure this old is not retried (ADR-0013).
   */
  isPastDeadline(command: Command, now: number): boolean {
    const policy = this.policyFor(command);
    return policy !== undefined && command.createdAt + policy.maxAgeMs <= now;
  }

  private policyFor(command: Command): ExpiryPolicy | undefined {
    return this.registry.resolve(command.type)?.expiry ?? this.global;
  }
}
