import type { Command, FailureKind } from '../../commands/command';

import type { RetryOptions } from './retry-policy';
import type { SyncPauseSource } from './sync-pause-source';
import type { SyncReport } from './sync-report';
import type { SyncTransport } from './sync-transport';

/** Synchronization settings. FIFO is the default ordering. */
export type SyncOptions = {
  mode?: 'automatic' | 'manual';
  order?: 'fifo' | 'lanes';
  reconnect?: boolean;
  intervalMs?: number;
  retry?: RetryOptions;
  transport?: SyncTransport;
  /** Pauses new dispatches while preserving real connectivity. */
  pause?: SyncPauseSource;
};

/** Readiness information shared by the scheduler and the interface. */
export type SyncSnapshot = Readonly<{
  isSyncing: boolean;
  readyCount: number;
  nextAttemptAt: number | null;
  /** Online, not paused and started: a ready head would be sent now. */
  canDispatch: boolean;
}>;

/** Context for a consumer's decision about a terminal command. */
export type TerminalFailure = Readonly<{
  command: Command;
  kind: FailureKind;
  error: unknown;
  awaited: boolean;
}>;

/** How the sync engine reaches the engine facade: its state and outcomes. */
export type SyncLifecycle = {
  restore: () => Promise<void>;
  /** False while the engine has no owner or is changing owners. */
  isActive: () => boolean;
  run: <T>(operation: () => Promise<T>) => Promise<T>;
  isAwaited: (id: string) => boolean;
  missing: (id: string) => void;
  /** Expires due commands; reports which ones and the next deadline. */
  expire: () => Promise<{
    expired: readonly string[];
    nextDeadline: number | null;
  }>;
  /** Delivers the report of a pass that finished. */
  passCompleted: (report: SyncReport) => void;
  dispatched: (command: Command, attempt: number) => void;
  completed: (command: Command, result: unknown) => void;
  failed: (command: Command, error: unknown) => void;
  deferred: (command: Command, error: unknown) => void;
  syncError: (error: unknown) => void;
};
