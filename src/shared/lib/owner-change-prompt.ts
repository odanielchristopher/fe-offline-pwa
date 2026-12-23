import type { OwnerChange, OwnerChangeAction } from '@shared/offline';

/**
 * Asks the person what to do with the previous technician's pending writes.
 *
 * @remarks
 * The engine calls `request` from `owner.onChange` and waits for the answer.
 * A dialog reads the open question with `getSnapshot` and answers it.
 */
export class OwnerChangePrompt {
  private question?: {
    change: OwnerChange;
    resolve: (action: OwnerChangeAction) => void;
  };
  private readonly listeners = new Set<() => void>();

  /** Opens the question and resolves with the person's answer. */
  request(change: OwnerChange): Promise<OwnerChangeAction> {
    this.question?.resolve('keep');
    return new Promise((resolve) => {
      this.question = { change, resolve };
      this.notify();
    });
  }

  /** The open question, or `null`. */
  getSnapshot = (): OwnerChange | null => this.question?.change ?? null;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Answers the open question. Without one, nothing happens. */
  answer(action: OwnerChangeAction): void {
    const question = this.question;
    if (!question) return;
    this.question = undefined;
    question.resolve(action);
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}
