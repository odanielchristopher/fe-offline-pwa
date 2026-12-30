/** How a caller of `send()` receives the outcome of its command. */
export type PendingCaller = Readonly<{
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}>;

/**
 * Callers of `send()` waiting for their command's outcome, by command ID.
 *
 * @remarks
 * Each caller is settled at most once: resolving or rejecting removes it.
 */
export class PendingCallers {
  private readonly callers = new Map<string, PendingCaller>();

  add(commandId: string, caller: PendingCaller): void {
    this.callers.set(commandId, caller);
  }

  has(commandId: string): boolean {
    return this.callers.has(commandId);
  }

  /** Makes the caller of a command wait for the ID that replaced it. */
  move(commandId: string, nextId: string): void {
    const caller = this.take(commandId);
    if (caller) this.add(nextId, caller);
  }

  /** Delivers the result. Returns whether someone was waiting for it. */
  resolve(commandId: string, value: unknown): boolean {
    const caller = this.take(commandId);
    caller?.resolve(value);
    return caller !== undefined;
  }

  /** Delivers the error, if someone is waiting. */
  reject(commandId: string, error: unknown): void {
    this.take(commandId)?.reject(error);
  }

  /** Rejects every waiting caller with the error made for its command. */
  rejectAll(errorFor: (commandId: string) => unknown): void {
    for (const commandId of [...this.callers.keys()]) {
      this.reject(commandId, errorFor(commandId));
    }
  }

  private take(commandId: string): PendingCaller | undefined {
    const caller = this.callers.get(commandId);
    this.callers.delete(commandId);
    return caller;
  }
}
