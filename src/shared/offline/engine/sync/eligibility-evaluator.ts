import type { Command, QueueSnapshot } from '../../commands/command';
import {
  findBlocker,
  firstBySubject,
  type FirstBySubject,
  type HasServerId,
} from '../../commands/command-dependencies';
import { declaresLane, type CommandRegistry } from '../command-registry';
import type {
  CommandEligibility,
  InspectedCommand,
  InspectedLane,
} from '../inspection';
import {
  commandVersion,
  definitionVersion,
} from '../lifecycle/command-migrator';

/** Engine-wide condition that stops every dispatch, if any. */
export type DispatchGate = { state: 'offline' | 'paused' | 'inactive' };

/** Heads that may be sent now and the earliest pending backoff. */
export type ReadyHeads = Readonly<{
  ready: readonly Command[];
  nextAttemptAt: number | null;
}>;

/** Every command's eligibility, grouped by effective lane. */
export type Eligibility = ReadyHeads &
  Readonly<{
    commands: readonly InspectedCommand[];
    lanes: readonly InspectedLane[];
  }>;

/** What eligibility reads: the queue, the dispatch gate and the clock. */
export type EligibilityInput = Readonly<{
  queue: Pick<QueueSnapshot, 'commands' | 'sendingIds'>;
  gate: DispatchGate | undefined;
  now: number;
}>;

/**
 * Decides which commands can be sent, one rule set for dispatch and inspection.
 *
 * @remarks
 * Pure: it reads the queue snapshot, the registry, the known server IDs and the
 * gate it is given and never schedules or changes anything. Each lane sends only its head; global
 * FIFO is a single lane, whose order already sends a command after the ones it
 * depends on.
 */
export class EligibilityEvaluator {
  private readonly registry: CommandRegistry;
  readonly order: 'fifo' | 'lanes';
  private readonly hasServerId: HasServerId | undefined;

  constructor(
    registry: CommandRegistry,
    order: 'fifo' | 'lanes' = 'fifo',
    hasServerId?: HasServerId,
  ) {
    this.registry = registry;
    this.order = order;
    this.hasServerId = hasServerId;
  }

  /** Lists the heads ready to send, skipping followers. */
  readyHeads(input: EligibilityInput): ReadyHeads {
    if (input.gate) return { ready: [], nextAttemptAt: null };
    const { ready, nextAttemptAt } = this.evaluate(input, false);
    return { ready, nextAttemptAt };
  }

  /** Evaluates every command, including the followers of each lane. */
  inspect(input: EligibilityInput): Eligibility {
    return this.evaluate(input, true);
  }

  private evaluate(input: EligibilityInput, detailed: boolean): Eligibility {
    const { queue, gate, now } = input;
    const ready: Command[] = [];
    const commands: InspectedCommand[] = [];
    const lanes = new Map<string | null, { headId: string; ids: string[] }>();
    const useLanes = this.order === 'lanes';
    let nextAttemptAt: number | null = null;
    // Built only when some head has dependencies.
    let first: FirstBySubject | undefined;
    const blockerOf = (command: Command) =>
      useLanes && command.dependsOn?.length
        ? findBlocker(
            command,
            (first ??= firstBySubject(queue.commands, this.hasServerId)),
          )
        : undefined;

    for (const command of queue.commands) {
      const lane = useLanes ? (command.lane ?? null) : null;
      const group = lanes.get(lane);
      if (group) {
        if (!detailed) continue;
        group.ids.push(command.id);
      } else {
        lanes.set(lane, { headId: command.id, ids: [command.id] });
      }

      const definition = this.registry.resolve(command.type);
      let eligibility: CommandEligibility;
      let blocker: Command | undefined;
      if (queue.sendingIds.includes(command.id)) {
        eligibility = { state: 'sending' };
      } else if (command.status === 'failed') {
        eligibility = { state: 'failed' };
      } else if (group) {
        eligibility = { state: 'queued', blockerId: group.headId };
      } else if (!definition) {
        eligibility = { state: 'waiting-for-handler', reason: 'missing-type' };
      } else if (commandVersion(command) > definitionVersion(definition)) {
        eligibility = { state: 'waiting-for-handler', reason: 'newer-version' };
      } else if (
        command.type !== definition.type ||
        commandVersion(command) < definitionVersion(definition)
      ) {
        eligibility = { state: 'waiting-for-migration' };
      } else if (
        useLanes &&
        ((declaresLane(definition) && command.lane === undefined) ||
          (definition.dependsOn && !command.dependsOn))
      ) {
        eligibility = { state: 'waiting-for-lane' };
      } else if ((blocker = blockerOf(command))) {
        eligibility = {
          state: 'waiting-for-dependency',
          blockerId: blocker.id,
        };
      } else if (gate) {
        eligibility = gate;
      } else if (
        command.nextAttemptAt !== undefined &&
        command.nextAttemptAt > now
      ) {
        eligibility = {
          state: 'backoff',
          nextAttemptAt: command.nextAttemptAt,
        };
        nextAttemptAt = Math.min(
          nextAttemptAt ?? command.nextAttemptAt,
          command.nextAttemptAt,
        );
      } else {
        eligibility = { state: 'ready' };
        ready.push(command);
      }
      if (detailed) {
        commands.push({
          command,
          lane,
          hasHandler: definition !== undefined,
          eligibility,
        });
      }
    }

    const states = new Map(
      commands.map(({ command, eligibility }) => [
        command.id,
        eligibility.state,
      ]),
    );
    return {
      ready,
      nextAttemptAt,
      commands,
      lanes: detailed
        ? [...lanes].map(([lane, { headId, ids }]) => ({
            lane,
            headId,
            commandIds: ids,
            state: states.get(headId)!,
          }))
        : [],
    };
  }
}
