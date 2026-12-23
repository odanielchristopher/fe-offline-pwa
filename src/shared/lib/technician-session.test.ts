import { describe, expect, it, vi } from 'vitest';

import { OwnerChangePrompt } from './owner-change-prompt';
import { TechnicianSession } from './technician-session';

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
    values,
  };
}

const KEY = 'technician';

describe('TechnicianSession', () => {
  it('restores the stored technician as the owner', async () => {
    const setOwner = vi.fn<(owner: string | null) => Promise<void>>(
      async () => {},
    );
    const session = new TechnicianSession(
      { setOwner },
      memoryStorage({ [KEY]: 't1' }),
      KEY,
    );

    expect(session.getSnapshot().status).toBe('restoring');
    await session.restore();

    expect(setOwner).toHaveBeenCalledWith('t1');
    expect(session.getSnapshot()).toEqual({
      status: 'signed-in',
      technicianId: 't1',
    });
  });

  it('is signed out without a stored technician', async () => {
    const setOwner = vi.fn<(owner: string | null) => Promise<void>>();
    const session = new TechnicianSession({ setOwner }, memoryStorage(), KEY);

    await session.restore();

    expect(setOwner).not.toHaveBeenCalled();
    expect(session.getSnapshot().status).toBe('signed-out');
  });

  it('switches through the owner and remembers the technician', async () => {
    let finish!: () => void;
    const setOwner = vi.fn<(owner: string | null) => Promise<void>>(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const storage = memoryStorage();
    const session = new TechnicianSession({ setOwner }, storage, KEY);
    const listener = vi.fn();
    session.subscribe(listener);

    const signingIn = session.signIn('t2');
    expect(session.getSnapshot()).toEqual({
      status: 'switching',
      technicianId: 't2',
    });
    expect(storage.values.has(KEY)).toBe(false);
    finish();
    await signingIn;

    expect(session.getSnapshot().status).toBe('signed-in');
    expect(storage.values.get(KEY)).toBe('t2');
    expect(listener).toHaveBeenCalledTimes(2);

    const signingOut = session.signOut();
    finish();
    await signingOut;
    expect(setOwner).toHaveBeenLastCalledWith(null);
    expect(session.getSnapshot()).toEqual({
      status: 'signed-out',
      technicianId: null,
    });
    expect(storage.values.has(KEY)).toBe(false);
  });

  it('goes back to the previous state when the owner change fails', async () => {
    const setOwner = vi.fn<(owner: string | null) => Promise<void>>(
      async () => {},
    );
    const storage = memoryStorage();
    const session = new TechnicianSession({ setOwner }, storage, KEY);
    await session.signIn('t1');
    setOwner.mockRejectedValueOnce(new Error('storage failed'));

    await expect(session.signIn('t2')).rejects.toThrow('storage failed');

    expect(session.getSnapshot()).toEqual({
      status: 'signed-in',
      technicianId: 't1',
    });
    expect(storage.values.get(KEY)).toBe('t1');
  });
});

describe('OwnerChangePrompt', () => {
  const change = { previous: 't1', next: 't2', pendingCount: 2 };

  it('resolves with the answer and closes the question', async () => {
    const prompt = new OwnerChangePrompt();
    const listener = vi.fn();
    prompt.subscribe(listener);

    const answer = prompt.request(change);
    expect(prompt.getSnapshot()).toEqual(change);
    prompt.answer('clear');

    await expect(answer).resolves.toBe('clear');
    expect(prompt.getSnapshot()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('ignores an answer without a question', () => {
    const prompt = new OwnerChangePrompt();
    expect(() => prompt.answer('keep')).not.toThrow();
  });

  it('keeps the data of a question replaced by a new one', async () => {
    const prompt = new OwnerChangePrompt();
    const first = prompt.request(change);
    const second = prompt.request({ ...change, next: 't3' });
    prompt.answer('clear');

    await expect(first).resolves.toBe('keep');
    await expect(second).resolves.toBe('clear');
  });
});
