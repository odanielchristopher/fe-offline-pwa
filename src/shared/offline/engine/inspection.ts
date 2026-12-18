import type { Command } from '../commands/command';
import type { ConnectivityStatus } from '../connectivity/connectivity-monitor';

/** The current scheduling gate for a command. */
export type CommandEligibility =
  | { state: 'queued'; blockerId: string }
  | { state: 'backoff'; nextAttemptAt: number }
  | {
      state:
        | 'ready'
        | 'sending'
        | 'failed'
        | 'waiting-for-handler'
        | 'waiting-for-lane'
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
}>;
