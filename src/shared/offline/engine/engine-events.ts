import type { Command } from '../commands/command';

import type { RetiredAction } from './engine-options';
import type { WaitingReason } from './inspection';
import type { ExpiryPolicy } from './lifecycle/expiry-evaluator';
import type { SyncReport } from './sync/sync-report';

/** Notifications for dispatch, outcomes and handler availability. */
export type EngineEvent =
  | { type: 'dispatched'; command: Command; attempt: number }
  | { type: 'completed'; command: Command; result: unknown; awaited: boolean }
  | {
      type: 'networkError' | 'retryScheduled' | 'failed';
      command: Command;
      error: unknown;
    }
  | {
      type: 'discarded' | 'reopened' | 'handlerAvailable';
      command: Command;
    }
  /**
   * The content changed through `edit(id, payload)`. `previousId` is present
   * when the command had already been sent and got a new ID.
   */
  | { type: 'edited'; command: Command; previousId?: string }
  /** A write joined this command, which was waiting to be sent. */
  | { type: 'compacted'; command: Command }
  /**
   * The server's ID of a record is known and differs from the device's. Emitted
   * before `completed`.
   */
  | {
      type: 'serverIdAssigned';
      entity: string;
      localId: string;
      serverId: string;
    }
  | { type: 'waitingForHandler'; command: Command; reason: WaitingReason }
  | {
      type: 'migrated';
      command: Command;
      fromType: string;
      fromVersion: number;
    }
  | { type: 'retired'; command: Command; action: RetiredAction }
  | { type: 'expired'; command: Command; action: ExpiryPolicy['action'] }
  | { type: 'ownerChanged'; owner: string | null; previous: string | null }
  | { type: 'ownerCleared'; owner: string; commands: readonly Command[] }
  | { type: 'syncCompleted'; report: SyncReport }
  | { type: 'syncError'; error: unknown };

/** The event of one type, also when the union declares several types together. */
export type EngineEventOf<
  T extends EngineEvent['type'],
  E = EngineEvent,
> = E extends { type: unknown }
  ? T extends E['type']
    ? E & { type: T }
    : never
  : never;
