import { beforeEach, describe, expect, it } from 'vitest';

import { IdempotencyStore, type StoredResponse } from './idempotency-store.ts';

const SCOPE = 'POST /users';

const response = (status: number): StoredResponse => ({
  status,
  headers: {},
  body: Buffer.from(String(status)),
});

describe('IdempotencyStore', () => {
  let store: IdempotencyStore;
  beforeEach(() => {
    store = new IdempotencyStore();
  });

  it.each([200, 201, 204])('replays a %i to the same key', (status) => {
    store.claim(SCOPE, 'key');
    store.complete(SCOPE, 'key', response(status));

    expect(store.claim(SCOPE, 'key')).toEqual({
      kind: 'replay',
      response: response(status),
    });
  });

  it.each([304, 400, 404, 409, 422, 500, 503])(
    'runs the write again after a %i',
    (status) => {
      store.claim(SCOPE, 'key');
      store.complete(SCOPE, 'key', response(status));

      expect(store.claim(SCOPE, 'key')).toEqual({ kind: 'new' });
    },
  );

  it('reports a key whose write is still running', () => {
    store.claim(SCOPE, 'key');

    expect(store.claim(SCOPE, 'key')).toEqual({ kind: 'running' });
  });

  it('keeps the same key apart in different scopes', () => {
    store.claim(SCOPE, 'key');
    store.complete(SCOPE, 'key', response(201));

    expect(store.claim('PATCH /users/1', 'key')).toEqual({ kind: 'new' });
  });

  it('accepts a released key again', () => {
    store.claim(SCOPE, 'key');
    store.release(SCOPE, 'key');

    expect(store.claim(SCOPE, 'key')).toEqual({ kind: 'new' });
  });
});
