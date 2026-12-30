import { afterEach, describe, expect, it, vi } from 'vitest';

import { CommandRegistry } from '../../engine/command-registry';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const execute = () => undefined;

function warnings() {
  vi.stubEnv('NODE_ENV', 'development');
  return vi.spyOn(console, 'warn').mockImplementation(() => undefined);
}

describe('CommandRegistry', () => {
  it('resolves former names to the type that replaced them', () => {
    const registered = vi.fn();
    const registry = new CommandRegistry(registered);
    registry.define({
      type: 'users.delete',
      replaces: ['users.remove', 'users.erase'],
      execute,
    });

    expect(registry.resolve('users.remove')?.type).toBe('users.delete');
    expect(registry.resolve('users.erase')?.type).toBe('users.delete');
    expect(registry.get('users.remove')).toBeUndefined();
    expect(registry.resolve('users.other')).toBeUndefined();
    expect(registered).toHaveBeenCalledExactlyOnceWith('users.delete');
  });

  it('keeps a declared type and the first replacement, warning about the rest', () => {
    const warn = warnings();
    const registry = new CommandRegistry(() => undefined);
    registry.define({ type: 'a', execute });
    registry.define({ type: 'b', replaces: ['a', 'old'], execute });
    registry.define({ type: 'c', replaces: ['old'], execute });
    registry.define({ type: 'old', execute });

    expect(registry.resolve('a')?.type).toBe('a');
    expect(registry.resolve('old')?.type).toBe('old');
    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      expect.stringContaining('"a" already resolves to "a"'),
      expect.stringContaining('"old" already resolves to "b"'),
      expect.stringContaining('"old" is declared, so it no longer resolves'),
    ]);
  });

  it('refuses compact without a subject', () => {
    const registry = new CommandRegistry(() => undefined);
    expect(() =>
      registry.define({ type: 'x', compact: 'latest', execute }),
    ).toThrow('declares compact without a subject');
    expect(registry.get('x')).toBeUndefined();
  });

  it('refuses to declare or replace a retired type, or to replace itself', () => {
    const registry = new CommandRegistry(() => undefined, {
      retiredTypes: ['users.archive'],
    });
    expect(registry.isRetired('users.archive')).toBe(true);
    expect(() => registry.define({ type: 'users.archive', execute })).toThrow(
      'retired',
    );
    expect(() =>
      registry.define({ type: 'x', replaces: ['users.archive'], execute }),
    ).toThrow('retired');
    expect(() =>
      registry.define({ type: 'x', replaces: ['x'], execute }),
    ).toThrow('cannot replace itself');
    expect(registry.get('x')).toBeUndefined();
  });
});
