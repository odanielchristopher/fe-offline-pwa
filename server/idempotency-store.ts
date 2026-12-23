/** A response kept so that a repeated request gets it again. */
export type StoredResponse = Readonly<{
  status: number;
  headers: Readonly<Record<string, string>>;
  body: Buffer;
}>;

type Entry = { state: 'running' } | { state: 'done'; response: StoredResponse };

/** What to do with a request that carries an idempotency key. */
export type Claim =
  | { kind: 'new' }
  | { kind: 'running' }
  | { kind: 'replay'; response: StoredResponse };

/**
 * Idempotency keys and their results, following docs/IDEMPOTENCY.md.
 *
 * @remarks
 * Demonstration only: keys live in memory, so restarting the API forgets
 * them, and the write and the stored result are not one transaction. A real
 * server keeps both in its database, in the same transaction, with a unique
 * constraint on the scope and the key.
 */
export class IdempotencyStore {
  private readonly entries = new Map<string, Entry>();

  /** Looks the key up in its scope and marks a new one as running. */
  claim(scope: string, key: string): Claim {
    const id = `${scope}\n${key}`;
    const entry = this.entries.get(id);
    if (entry?.state === 'done')
      return { kind: 'replay', response: entry.response };
    if (entry?.state === 'running') return { kind: 'running' };
    this.entries.set(id, { state: 'running' });
    return { kind: 'new' };
  }

  /**
   * Keeps a definitive result. A 5xx is not kept: the next attempt must run
   * the write again.
   */
  complete(scope: string, key: string, response: StoredResponse): void {
    const id = `${scope}\n${key}`;
    if (response.status >= 500) {
      this.entries.delete(id);
    } else {
      this.entries.set(id, { state: 'done', response });
    }
  }

  /** Forgets a key whose write never reached the upstream. */
  release(scope: string, key: string): void {
    this.entries.delete(`${scope}\n${key}`);
  }
}
