/** How a caller of `send()` receives the outcome of its command. */
export type PendingCaller = Readonly<{
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}>;

/**
 * Callers of `send()` waiting for their command's outcome, by command ID.
 *
 * @remarks
 * A command that joined several writes has several callers, and all receive
 * the same outcome. Each is settled at most once: resolving or rejecting
 * removes it.
 */
export class PendingCallers {
  private readonly callers = new Map<string, readonly PendingCaller[]>();

  add(commandId: string, ...callers: readonly PendingCaller[]): void {
    const waiting = this.callers.get(commandId) ?? [];
    this.callers.set(commandId, [...waiting, ...callers]);
  }

  has(commandId: string): boolean {
    return this.callers.has(commandId);
  }

  /** Makes the callers of a command wait for the ID that replaced it. */
  move(commandId: string, nextId: string): void {
    const callers = this.take(commandId);
    if (callers.length) this.add(nextId, ...callers);
  }

  /** Delivers the result. Returns whether someone was waiting for it. */
  resolve(commandId: string, value: unknown): boolean {
    const callers = this.take(commandId);
    for (const { resolve } of callers) resolve(value);
    return callers.length > 0;
  }

  /** Delivers the error to whoever is waiting. */
  reject(commandId: string, error: unknown): void {
    for (const { reject } of this.take(commandId)) reject(error);
  }

  /** Rejects every waiting caller with the error made for its command. */
  rejectAll(errorFor: (commandId: string) => unknown): void {
    for (const commandId of [...this.callers.keys()]) {
      this.reject(commandId, errorFor(commandId));
    }
  }

  private take(commandId: string): readonly PendingCaller[] {
    const callers = this.callers.get(commandId) ?? [];
    this.callers.delete(commandId);
    return callers;
  }
}
