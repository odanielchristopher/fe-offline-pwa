/** Fills the array it receives with random bytes. */
type RandomSource = (array: Uint8Array<ArrayBuffer>) => unknown;

/** Formats 16 random bytes as an RFC 9562 version 4 UUID. */
export function uuidV4(getRandomValues: RandomSource): string {
  const bytes = new Uint8Array(16);
  getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

/**
 * Chooses the default command ID generator for this platform.
 *
 * @remarks
 * Uses `crypto.randomUUID()`, then a version 4 UUID from
 * `crypto.getRandomValues()`, which also exists outside secure contexts.
 * Without either, it throws: IDs must be unique across devices for the
 * server's idempotency, so the engine needs `generateId`.
 */
export function defaultIdGenerator(): () => string {
  const source = globalThis.crypto;
  if (typeof source?.randomUUID === 'function') {
    return () => source.randomUUID!();
  }
  if (typeof source?.getRandomValues === 'function') {
    return () => uuidV4((array) => source.getRandomValues!(array));
  }
  throw new Error(
    'No crypto.randomUUID or crypto.getRandomValues on this platform: pass generateId to the OfflineEngine.',
  );
}
