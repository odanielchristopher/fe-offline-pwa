import type { Command, FailureKind } from '../commands/command';
import type { ConnectivityMonitor } from '../connectivity/connectivity-monitor';
import type { OfflineStorage } from '../storage/offline-storage';

import type { ExpiryPolicy } from './lifecycle/expiry-evaluator';
import type { OwnerOptions } from './owner/owner-scope';
import type { SyncOptions, TerminalFailure } from './sync/sync-engine';

/** Storage, connectivity and policies used by an engine. */
export type OfflineEngineOptions = {
  storage: OfflineStorage;
  connectivity: ConnectivityMonitor;
  /** Defaults to waiting for a definition. Strict mode rejects restoration. */
  missingHandler?: 'wait' | 'strict';
  /** Defaults to automatic synchronization. */
  sync?: SyncOptions;
  /** Classifies an unsuccessful send using the application's protocol. */
  classifyError?: (error: unknown, command: Command) => FailureKind;
  /** Chooses whether to keep a terminal failure in the queue. Defaults to retain. */
  onTerminalFailure?: (failure: TerminalFailure) => 'retain' | 'remove';
  /** Classifies transport failures while the monitor still reports online. */
  isNetworkError?: (error: unknown) => boolean;
  /**
   * Creates command IDs, which must be unique across devices. Defaults to
   * `crypto.randomUUID()`, then a UUID from `crypto.getRandomValues()`;
   * without either, construction throws and asks for this option.
   */
  generateId?: () => string;
  /**
   * Types removed from the code and what to do with their stored commands at
   * restoration: remove them, or keep them as terminal failures.
   *
   * @remarks
   * `discard` removes a command only when nothing follows it in its lane;
   * otherwise it fails, and the lane waits for a decision (ADR-0011).
   */
  retiredTypes?: Readonly<Record<string, RetiredAction>>;
  /**
   * Validity of pending commands. Off by default; a type's own `expiry`
   * overrides it.
   */
  expiry?: ExpiryPolicy;
  /**
   * Gives the queue one owner at a time. Without it, there is a single queue.
   * With it, nothing is stored or sent until `setOwner` names one.
   */
  owner?: OwnerOptions;
};

/** What restoration does with a stored command of a retired type. */
export type RetiredAction = 'discard' | 'fail';
