import { afterEach, describe, expect, it, vi } from 'vitest';

import { MemoryStorage, OfflineEngine } from '../../index';
import { defaultIdGenerator, uuidV4 } from '../../shared/uuid';
import { FakeNetwork } from '../connectivity/fake-network';

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => vi.unstubAllGlobals());

describe('uuidV4', () => {
  it('sets the version and variant bits over the random bytes', () => {
    const zeros = uuidV4((array) => array.fill(0));
    expect(zeros).toBe('00000000-0000-4000-8000-000000000000');
    const ones = uuidV4((array) => array.fill(0xff));
    expect(ones).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
    expect(uuidV4((array) => crypto.getRandomValues(array))).toMatch(UUID_V4);
  });
});

describe('defaultIdGenerator', () => {
  it('prefers crypto.randomUUID', () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'from-random-uuid' });
    expect(defaultIdGenerator()()).toBe('from-random-uuid');
  });

  it('falls back to getRandomValues, as outside secure contexts', () => {
    const getRandomValues = vi.fn((array: Uint8Array) => array.fill(7));
    vi.stubGlobal('crypto', { getRandomValues });
    const generate = defaultIdGenerator();
    expect(generate()).toMatch(UUID_V4);
    expect(getRandomValues).toHaveBeenCalledOnce();
  });

  it('makes the engine ask for generateId when there is no crypto', () => {
    vi.stubGlobal('crypto', undefined);
    const options = {
      storage: new MemoryStorage(),
      connectivity: new FakeNetwork('online'),
    };
    expect(() => new OfflineEngine(options)).toThrow('pass generateId');
    expect(
      () => new OfflineEngine({ ...options, generateId: () => 'own' }),
    ).not.toThrow();
  });
});
