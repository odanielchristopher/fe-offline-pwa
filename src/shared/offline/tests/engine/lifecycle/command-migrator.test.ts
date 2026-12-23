import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Command } from '../../../commands/command';
import {
  CommandRegistry,
  type CommandDefinition,
} from '../../../engine/command-registry';
import { CommandMigrationError } from '../../../engine/errors';
import { CommandMigrator } from '../../../engine/lifecycle/command-migrator';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function stored(patch: Partial<Command> = {}): Command {
  return {
    id: 'c1',
    type: 'users.create',
    payload: { name: 'Ana Lima' },
    status: 'pending',
    attempts: 0,
    createdAt: 0,
    sequence: 1,
    ...patch,
  };
}

function definition(patch: Partial<CommandDefinition> = {}): CommandDefinition {
  return { type: 'users.create', execute: () => undefined, ...patch };
}

type V1 = { name: string };
type V2 = { first: string; last: string };
type V3 = V2 & { active: boolean };

const migrate = {
  1: (old: V1): V2 => {
    const [first = '', last = ''] = old.name.split(' ');
    return { first, last };
  },
  2: (old: V2): V3 => ({ ...old, active: true }),
};

describe('CommandMigrator', () => {
  const migrator = new CommandMigrator();

  it('chains the steps from a record without version to the declared one', () => {
    expect(
      migrator.plan(stored(), definition({ version: 3, migrate })),
    ).toEqual({
      status: 'migrated',
      type: 'users.create',
      fromType: 'users.create',
      from: 1,
      version: 3,
      payload: { first: 'Ana', last: 'Lima', active: true },
    });
    expect(
      migrator.plan(
        stored({ version: 2, payload: { first: 'A', last: 'B' } }),
        definition({ version: 3, migrate }),
      ),
    ).toEqual({
      status: 'migrated',
      type: 'users.create',
      fromType: 'users.create',
      from: 2,
      version: 3,
      payload: { first: 'A', last: 'B', active: true },
    });
  });

  it('renames a former type, with or without payload steps', () => {
    expect(
      migrator.plan(
        stored({ type: 'users.add' }),
        definition({ replaces: ['users.add'] }),
      ),
    ).toEqual({
      status: 'migrated',
      type: 'users.create',
      fromType: 'users.add',
      from: 1,
      version: 1,
      payload: { name: 'Ana Lima' },
    });
    expect(
      migrator.plan(
        stored({ type: 'users.add', version: 3 }),
        definition({ version: 2, replaces: ['users.add'] }),
      ),
    ).toEqual({ status: 'newer' });
  });

  it('leaves current records alone and reports newer ones', () => {
    expect(migrator.plan(stored(), definition())).toEqual({
      status: 'current',
    });
    expect(
      migrator.plan(stored({ version: 3 }), definition({ version: 2 })),
    ).toEqual({ status: 'newer' });
  });

  it('rejects a missing step, a throwing step, a promise and a non-JSON result', () => {
    const cases: Array<[CommandDefinition['migrate'], string]> = [
      [{ 2: migrate[2] }, 'no migration is declared'],
      [
        {
          1: () => {
            throw new Error('bad name');
          },
        },
        'bad name',
      ],
      [{ 1: async () => ({}) }, 'migrations must be synchronous'],
      [{ 1: () => () => undefined }, 'the result is not JSON'],
      [{ 1: () => undefined }, 'the result is not JSON'],
    ];
    for (const [steps, reason] of cases) {
      let error: unknown;
      try {
        migrator.plan(stored(), definition({ version: 2, migrate: steps }));
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(CommandMigrationError);
      expect(error).toMatchObject({
        name: 'CommandMigrationError',
        commandId: 'c1',
        fromVersion: 1,
      });
      expect((error as Error).message).toContain(reason);
    }
  });
});

describe('CommandRegistry versions', () => {
  it('rejects an invalid version and warns about missing steps in development', () => {
    vi.stubEnv('NODE_ENV', 'development');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const registry = new CommandRegistry(() => undefined);
    expect(() => registry.define(definition({ version: 0 }))).toThrow(
      RangeError,
    );
    registry.define(definition({ version: 3, migrate: { 2: migrate[2] } }));
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('no migration from version 1'),
    );
  });
});
