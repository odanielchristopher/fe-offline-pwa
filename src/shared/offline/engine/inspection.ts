import type { Command } from '../commands/command';
import type { ConnectivityStatus } from '../connectivity/connectivity-monitor';

/**
 * Why a pending command cannot be handled by the code that is running.
 *
 * @remarks
 * `missing-type`: no definition was declared. `newer-version`: the command was
 * stored by newer code than the declared definition, as after a rollback.
 */
export type WaitingReason = 'missing-type' | 'newer-version';

/**
 * The current scheduling gate for a command.
 *
 * @remarks
 * `waiting-for-dependency` points to the oldest command it waits for, which may
 * have failed. `waiting-for-lane` and `waiting-for-migration` are brief: a
 * definition was just declared and the engine is still assigning the lane and
 * the dependencies, or rewriting the stored type or payload.
 */
export type CommandEligibility =
  | { state: 'queued' | 'waiting-for-dependency'; blockerId: string }
  | { state: 'backoff'; nextAttemptAt: number }
  | { state: 'waiting-for-handler'; reason: WaitingReason }
  | {
      state:
        | 'ready'
        | 'sending'
        | 'failed'
        | 'waiting-for-lane'
        | 'waiting-for-migration'
        | 'offline'
        | 'paused'
        | 'inactive';
    };

/** A command and the scheduling decision under its effective lane. */
export type InspectedCommand = Readonly<{
  command: Command;
  lane: string | null;
  hasHandler: boolean;
  eligibility: CommandEligibility;
}>;

/**
 * One FIFO lane in persisted sequence order.
 *
 * @remarks
 * `state` is the eligibility of the head, the only command the lane can send.
 * Global FIFO reports a single lane with `lane: null`.
 */
export type InspectedLane = Readonly<{
  lane: string | null;
  headId: string;
  commandIds: readonly string[];
  state: CommandEligibility['state'];
}>;

/** A point-in-time view of dispatch eligibility in persisted sequence order. */
export type EngineInspection = Readonly<{
  order: 'fifo' | 'lanes';
  mode: 'automatic' | 'manual';
  connectivity: ConnectivityStatus;
  paused: boolean;
  isSyncing: boolean;
  commands: readonly InspectedCommand[];
  lanes: readonly InspectedLane[];
  /** Current owner, `null` when none. Absent without the `owner` option. */
  owner?: string | null;
}>;
