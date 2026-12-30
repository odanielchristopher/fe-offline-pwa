import { describe, expect, it, vi } from 'vitest';

import { PendingCallers } from '../../engine/pending-callers';

function caller() {
  return { resolve: vi.fn(), reject: vi.fn() };
}

describe('PendingCallers', () => {
  it('resolves a caller once and reports whether it was waiting', () => {
    const callers = new PendingCallers();
    const waiting = caller();
    callers.add('a', waiting);

    expect(callers.has('a')).toBe(true);
    expect(callers.resolve('a', 'result')).toBe(true);
    expect(callers.resolve('a', 'again')).toBe(false);
    expect(callers.has('a')).toBe(false);
    expect(waiting.resolve).toHaveBeenCalledExactlyOnceWith('result');
  });

  it('gives every caller of a command the same outcome', () => {
    const callers = new PendingCallers();
    const [first, second] = [caller(), caller()];
    callers.add('a', first);
    callers.add('a', second);
    callers.move('a', 'b');

    expect(callers.resolve('b', 'result')).toBe(true);
    expect(first.resolve).toHaveBeenCalledExactlyOnceWith('result');
    expect(second.resolve).toHaveBeenCalledExactlyOnceWith('result');
  });

  it('moves a caller to another command', () => {
    const callers = new PendingCallers();
    const waiting = caller();
    callers.add('a', waiting);
    callers.move('a', 'b');
    callers.move('missing', 'c');

    expect(callers.has('a')).toBe(false);
    expect(callers.has('c')).toBe(false);
    expect(callers.resolve('b', 'result')).toBe(true);
    expect(waiting.resolve).toHaveBeenCalledExactlyOnceWith('result');
  });

  it('rejects one caller, or every caller with its own error', () => {
    const callers = new PendingCallers();
    const [a, b, c] = [caller(), caller(), caller()];
    callers.add('a', a);
    callers.add('b', b);
    callers.add('c', c);

    callers.reject('a', 'only a');
    callers.reject('missing', 'nobody');
    callers.rejectAll((id) => `left ${id}`);

    expect(a.reject).toHaveBeenCalledExactlyOnceWith('only a');
    expect(b.reject).toHaveBeenCalledExactlyOnceWith('left b');
    expect(c.reject).toHaveBeenCalledExactlyOnceWith('left c');
    expect(callers.has('b')).toBe(false);
  });
});
