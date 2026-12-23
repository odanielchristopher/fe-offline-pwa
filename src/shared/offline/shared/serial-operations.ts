/**
 * Runs asynchronous operations one after another, in call order.
 *
 * @remarks
 * A failed operation rejects its own caller and does not stop the ones queued
 * after it.
 */
export class SerialOperations {
  private tail: Promise<unknown> = Promise.resolve();

  /** Queues `operation` after every operation queued before it. */
  run<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.tail.then(operation);
    this.tail = result.catch(() => undefined);
    return result;
  }
}
