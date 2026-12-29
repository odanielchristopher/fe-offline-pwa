import { describe, expect, it } from 'vitest';

import type { Command } from '../../commands/command';
import {
  applyPatch,
  createCommand,
  editCommand,
  encodePayload,
  rewriteCommand,
} from '../../commands/command-records';

const stored: Command = {
  id: 'a',
  type: 'save',
  payload: { name: 'One' },
  status: 'failed',
  attempts: 2,
  createdAt: 10,
  sequence: 3,
  version: 2,
  lastError: { name: 'Error', message: 'Rejected' },
  nextAttemptAt: 50,
};

describe('command records', () => {
  it('stores the payload as it was when encoded', () => {
    const payload = { name: 'One', at: new Date(0) };
    const encoded = encodePayload(payload);
    payload.name = 'Changed';

    const command = createCommand<typeof payload>('save', encoded, {
      id: 'a',
      sequence: 1,
      createdAt: 5,
    });

    expect(command).toEqual({
      id: 'a',
      type: 'save',
      payload: { name: 'One', at: '1970-01-01T00:00:00.000Z' },
      status: 'pending',
      attempts: 0,
      createdAt: 5,
      sequence: 1,
      version: 1,
    });
    expect(command).not.toHaveProperty('lane');
  });

  it('rejects a payload that is not JSON when encoding', () => {
    expect(() => encodePayload({ count: 1n })).toThrow();
  });

  it('selects the lane from the stored payload and the ID', () => {
    const command = createCommand<{ user: string }>(
      'save',
      encodePayload({ user: 'u1' }),
      {
        id: 'a',
        sequence: 1,
        createdAt: 0,
        version: 3,
        lane: (payload, id) => `${payload.user}:${id}`,
      },
    );

    expect(command.lane).toBe('u1:a');
    expect(command.version).toBe(3);
  });

  it('leaves out the optional fields a patch clears', () => {
    const patched = applyPatch(stored, {
      status: 'pending',
      lastError: undefined,
      nextAttemptAt: undefined,
    });

    expect(patched).not.toHaveProperty('lastError');
    expect(patched).not.toHaveProperty('nextAttemptAt');
    expect(patched).toMatchObject({ status: 'pending', attempts: 2 });
  });

  it('rewrites type, payload and version, keeping the identity', () => {
    expect(
      rewriteCommand(stored, { type: 'save', payload: { n: 1 }, version: 3 }),
    ).toEqual({ ...stored, payload: { n: 1 }, version: 3 });
    expect(
      rewriteCommand(stored, { type: 'store', payload: null, version: 2 }),
    ).toMatchObject({ id: 'a', sequence: 3, type: 'store' });
  });

  it('ignores a rewrite to the same type at the same or an older version', () => {
    expect(
      rewriteCommand(stored, { type: 'save', payload: null, version: 2 }),
    ).toBeUndefined();
    expect(
      rewriteCommand(stored, { type: 'save', payload: null, version: 1 }),
    ).toBeUndefined();
  });
});

describe('editCommand', () => {
  it('replaces the content and clears the previous outcome', () => {
    const { lastError, nextAttemptAt, ...rest } = stored;
    expect([lastError, nextAttemptAt]).not.toContain(undefined);
    expect(
      editCommand(
        { ...stored, lane: 'kept', retryAttempts: 3 },
        {
          payload: { name: 'Two' },
          createdAt: 99,
          address: { lane: 'other', subject: { entity: 'user', id: '1' } },
        },
      ),
    ).toEqual({
      ...rest,
      payload: { name: 'Two' },
      createdAt: 99,
      status: 'pending',
      lane: 'kept',
      subject: { entity: 'user', id: '1' },
    });
  });
});
