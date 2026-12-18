/** Receives a listener error that must not interrupt the notification. */
export type ListenerErrorReporter = (error: unknown) => void;

/** Rethrows asynchronously so the error is never swallowed nor propagated. */
export function rethrowAsync(error: unknown): void {
  queueMicrotask(() => {
    throw error;
  });
}

/**
 * Listeners notified in isolation from one another.
 *
 * @remarks
 * An error thrown by one listener reaches neither the caller nor the remaining
 * listeners. It goes to the reporter, which rethrows it asynchronously by
 * default so it still surfaces as an uncaught error.
 */
export class ListenerSet<Args extends unknown[] = []> {
  private readonly listeners = new Set<(...args: Args) => void>();
  private readonly report: ListenerErrorReporter;

  constructor(report: ListenerErrorReporter = rethrowAsync) {
    this.report = report;
  }

  /** Number of subscribed listeners. */
  get size(): number {
    return this.listeners.size;
  }

  /** Adds a listener. The returned function removes it and is idempotent. */
  add(listener: (...args: Args) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Removes a listener and tells whether it was subscribed. */
  delete(listener: (...args: Args) => void): boolean {
    return this.listeners.delete(listener);
  }

  /** Calls every listener, isolating failures through the reporter. */
  notify(...args: Args): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(...args);
      } catch (error) {
        this.report(error);
      }
    }
  }

  /** Removes every listener. */
  clear(): void {
    this.listeners.clear();
  }
}
