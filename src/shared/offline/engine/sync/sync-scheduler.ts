import type { CommandQueue } from '../../commands/command-queue';
import type { ConnectivityMonitor } from '../../connectivity/connectivity-monitor';
import { positiveInteger } from '../../shared/positive-integer';
import { timerDelay } from '../../shared/timers';

import type { SyncPauseSource } from './sync-pause-source';

type Dependencies = {
  queue: CommandQueue;
  connectivity: ConnectivityMonitor;
  pause?: SyncPauseSource;
  mode: 'automatic' | 'manual';
  reconnect?: boolean;
  intervalMs?: number;
};

/** What the scheduler asks of the engine when something changes. */
export type SchedulerHandlers = {
  /** Recomputes readiness after an input changed. */
  refresh: () => void;
  /** Starts a pass if the engine is automatic and has ready heads. */
  trigger: () => void;
  /** Expires the commands whose validity ended. */
  expire: () => void;
};

/**
 * Decides when to look at the queue again.
 *
 * @remarks
 * Owns the subscriptions to the queue, connectivity and pause, the optional
 * interval, the backoff wake-up timer and the expiry timer. It never sends
 * anything itself.
 */
export class SyncScheduler {
  private readonly deps: Dependencies;
  private stops: (() => void)[] = [];
  private wakeup?: ReturnType<typeof setTimeout>;
  private expiry?: ReturnType<typeof setTimeout>;
  private interval?: ReturnType<typeof setInterval>;

  constructor(deps: Dependencies) {
    this.deps = deps;
    if (deps.intervalMs !== undefined) {
      positiveInteger(deps.intervalMs, 'Sync interval');
    }
  }

  /** Subscribes to every input. Call once. */
  start({ refresh, trigger, expire }: SchedulerHandlers): void {
    const { queue, connectivity, pause, mode, reconnect, intervalMs } =
      this.deps;
    this.stops = [
      queue.subscribe(() => refresh()),
      connectivity.subscribe((status) => {
        refresh();
        if (status === 'online' && reconnect !== false) trigger();
      }),
    ];
    if (pause) {
      this.stops.push(
        pause.subscribe(() => {
          refresh();
          trigger();
        }),
      );
    }
    if (mode === 'automatic' && intervalMs !== undefined) {
      this.interval = setInterval(() => trigger(), timerDelay(intervalMs));
    }
    this.wake = () => {
      refresh();
      trigger();
    };
    this.expire = expire;
  }

  /** Observes every input that can change an inspection result. */
  observeInputs(listener: () => void): () => void {
    const stops = [
      this.deps.queue.subscribe(listener),
      this.deps.connectivity.subscribe(listener),
      this.deps.pause?.subscribe(listener),
    ];
    return () => stops.forEach((stop) => stop?.());
  }

  /** Wakes the engine when the earliest backoff ends. */
  scheduleWakeup(nextAttemptAt: number | null): void {
    clearTimeout(this.wakeup);
    if (nextAttemptAt !== null) {
      this.wakeup = setTimeout(
        () => this.wake(),
        timerDelay(nextAttemptAt - Date.now()),
      );
    }
  }

  /** Expires commands when the earliest validity ends. */
  scheduleExpiry(deadline: number | null): void {
    clearTimeout(this.expiry);
    if (deadline !== null) {
      this.expiry = setTimeout(
        () => this.expire(),
        timerDelay(deadline - Date.now()),
      );
    }
  }

  /** Releases subscriptions and timers. */
  dispose(): void {
    this.stops.forEach((stop) => stop());
    this.stops = [];
    clearTimeout(this.wakeup);
    clearTimeout(this.expiry);
    clearInterval(this.interval);
  }

  private wake: () => void = () => undefined;
  private expire: () => void = () => undefined;
}
