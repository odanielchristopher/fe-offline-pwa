import type { CommandQueue } from '../../commands/command-queue';
import type { ConnectivityMonitor } from '../../connectivity/connectivity-monitor';
import { ListenerSet } from '../../shared/listener-set';

import type {
  DispatchGate,
  EligibilityEvaluator,
  EligibilityInput,
} from './eligibility-evaluator';
import type { SyncPauseSource } from './sync-pause-source';
import type { SyncSnapshot } from './sync-types';

/** What readiness reads. */
export type SyncReadinessOptions = Readonly<{
  queue: CommandQueue;
  connectivity: ConnectivityMonitor;
  pause?: SyncPauseSource;
  eligibility: EligibilityEvaluator;
  /** Started, not disposed, and the engine has an owner that is not changing. */
  isRunning: () => boolean;
}>;

/**
 * Whether commands may be sent now and how many are ready, published as a
 * snapshot that changes only when one of its values does.
 */
export class SyncReadiness {
  private readonly queue: CommandQueue;
  private readonly connectivity: ConnectivityMonitor;
  private readonly pause?: SyncPauseSource;
  private readonly eligibility: EligibilityEvaluator;
  private readonly isRunning: () => boolean;
  private readonly listeners = new ListenerSet();
  private snapshot: SyncSnapshot = {
    isSyncing: false,
    readyCount: 0,
    nextAttemptAt: null,
    canDispatch: false,
  };

  constructor(options: SyncReadinessOptions) {
    this.queue = options.queue;
    this.connectivity = options.connectivity;
    this.pause = options.pause;
    this.eligibility = options.eligibility;
    this.isRunning = options.isRunning;
  }

  getSnapshot(): SyncSnapshot {
    return this.snapshot;
  }

  subscribe(listener: () => void): () => void {
    return this.listeners.add(listener);
  }

  isPaused(): boolean {
    return this.pause?.getSnapshot() ?? false;
  }

  /** Why nothing may be sent now, or `undefined` when a ready head would go. */
  gate(): DispatchGate | undefined {
    if (!this.connectivity.isOnline()) return { state: 'offline' };
    if (this.isPaused()) return { state: 'paused' };
    if (!this.isRunning()) return { state: 'inactive' };
  }

  /** The current input for the eligibility rules. */
  input(): EligibilityInput {
    return {
      queue: this.queue.getSnapshot(),
      gate: this.gate(),
      now: Date.now(),
    };
  }

  /**
   * Recomputes the snapshot and notifies when it changed. Returns when the
   * next deferred command becomes ready, for the wakeup.
   */
  refresh(isSyncing: boolean): number | null {
    const input = this.input();
    const { ready, nextAttemptAt } = this.eligibility.readyHeads(input);
    const next: SyncSnapshot = {
      readyCount: ready.length,
      nextAttemptAt,
      isSyncing,
      canDispatch: input.gate === undefined,
    };
    const previous = this.snapshot;
    if (
      previous.readyCount !== next.readyCount ||
      previous.nextAttemptAt !== next.nextAttemptAt ||
      previous.isSyncing !== next.isSyncing ||
      previous.canDispatch !== next.canDispatch
    ) {
      this.snapshot = next;
      this.listeners.notify();
    }
    return nextAttemptAt;
  }
}
