/** Connectivity as observed by a {@link ConnectivityMonitor}. */
export type ConnectivityStatus = 'online' | 'offline';

/** Receives every connectivity change. */
export type ConnectivityListener = (status: ConnectivityStatus) => void;

/**
 * Connectivity port of the offline engine core.
 *
 * @remarks
 * A monitor owns one piece of state, the current {@link ConnectivityStatus},
 * and notifies listeners only when it changes. It has no dependency on any
 * library or platform API: concrete monitors (adapters) decide how the status
 * is observed.
 *
 * Lifecycle is driven by subscriptions and is the same for every monitor: the
 * first subscriber activates it (adapters start listening to events or
 * polling) and the last unsubscribe deactivates it. A monitor without
 * subscribers does no background work.
 *
 * @example
 * ```ts
 * const unsubscribe = monitor.subscribe((status) => {
 *   console.log(`API is ${status}`);
 * });
 * ```
 */
export abstract class ConnectivityMonitor {
  private status: ConnectivityStatus;
  private readonly listeners = new Set<ConnectivityListener>();

  /**
   * @param initialStatus - Status reported before the first observation.
   */
  protected constructor(initialStatus: ConnectivityStatus) {
    this.status = initialStatus;
  }

  /**
   * Returns the last observed status.
   *
   * @returns The current connectivity status.
   */
  getStatus(): ConnectivityStatus {
    return this.status;
  }

  /**
   * Shorthand for `getStatus() === 'online'`.
   *
   * @returns `true` when the monitor considers the target reachable.
   */
  isOnline(): boolean {
    return this.getStatus() === 'online';
  }

  /**
   * Whether at least one listener is subscribed and the monitor is active.
   *
   * @returns `true` while the monitor is observing connectivity.
   */
  isActive(): boolean {
    return this.listeners.size > 0;
  }

  /**
   * Subscribes to status changes.
   *
   * @param listener - Called with the new status after every change. It is
   * not called with the current status; read it with {@link getStatus}.
   * @returns A function that removes the listener. Calling it more than once
   * has no effect.
   */
  subscribe(listener: ConnectivityListener): () => void {
    const wasActive = this.isActive();

    this.listeners.add(listener);

    if (!wasActive) {
      this.activate();
    }

    return () => {
      if (!this.listeners.delete(listener)) {
        return;
      }

      if (!this.isActive()) {
        this.deactivate();
      }
    };
  }

  /**
   * Records a new status and notifies listeners when it differs from the
   * current one. An error thrown by a listener does not reach the caller or the
   * other listeners; see {@link ConnectivityMonitor.reportListenerError}.
   *
   * @param status - Newly observed status.
   */
  protected setStatus(status: ConnectivityStatus): void {
    if (status === this.status) {
      return;
    }

    this.status = status;
    this.listeners.forEach((listener) => {
      try {
        listener(status);
      } catch (error) {
        this.reportListenerError(error);
      }
    });
  }

  /**
   * Reports an error thrown by a listener.
   *
   * @remarks
   * A failing listener must not stop the others or the code that changed the
   * status, so {@link ConnectivityMonitor.setStatus} isolates every call. The
   * default rethrows the error asynchronously: it is never swallowed, and it
   * surfaces as an uncaught error (the console in a browser) without
   * interrupting the notification loop. Override it to log the error elsewhere.
   *
   * @param error - Value thrown by the listener.
   */
  protected reportListenerError(error: unknown): void {
    queueMicrotask(() => {
      throw error;
    });
  }

  /** Starts observing connectivity. Called when the first listener subscribes. */
  protected abstract activate(): void;

  /** Stops observing connectivity. Called when the last listener unsubscribes. */
  protected abstract deactivate(): void;
}
