import { describe, expect, it } from 'vitest';

import type { Command } from '../../commands/command';
import {
  findBlocker,
  firstBySubject,
  hasDependents,
  selectDependencies,
} from '../../commands/command-dependencies';

const site = (id: string) => ({ entity: 'site', id });

function command(sequence: number, patch: Partial<Command> = {}): Command {
  return {
    id: `c${sequence}`,
    type: 'save',
    payload: null,
    status: 'pending',
    attempts: 0,
    createdAt: 0,
    sequence,
    ...patch,
  };
}

describe('selectDependencies', () => {
  const owner = { id: 'c3', subject: site('own'), upTo: 2 };

  it('drops repeated records and the subject of the command', () => {
    expect(
      selectDependencies(null, owner, () => [
        site('1'),
        site('own'),
        site('1'),
      ]),
    ).toEqual([{ ...site('1'), upTo: 2 }]);
  });

  it('keeps the limit of a record that was already named', () => {
    const previous = [{ ...site('1'), upTo: 1 }];
    expect(
      selectDependencies(null, { ...owner, previous }, () => [
        site('1'),
        site('2'),
      ]),
    ).toEqual([
      { ...site('1'), upTo: 1 },
      { ...site('2'), upTo: 2 },
    ]);
  });

  it('accepts an empty list', () => {
    expect(selectDependencies(null, owner, () => [])).toEqual([]);
  });

  it.each([
    ['a single subject', site('1')],
    ['nothing', undefined],
    ['an incomplete subject', [{ entity: 'site', id: '' }]],
  ])('throws with %s', (_, value) => {
    expect(() => selectDependencies(null, owner, () => value as never)).toThrow(
      TypeError,
    );
  });
});

describe('findBlocker', () => {
  const commands = [
    command(1, { subject: site('1') }),
    command(2, { subject: site('2') }),
    command(3, { subject: site('1') }),
  ];
  const blocker = (subjects: string[], upTo: number) =>
    findBlocker(
      command(9, { dependsOn: subjects.map((id) => ({ ...site(id), upTo })) }),
      firstBySubject(commands),
    )?.id;

  it('returns the oldest command among all the records', () => {
    expect(blocker(['2', '1'], 8)).toBe('c1');
  });

  it('ignores commands written after the content and unknown records', () => {
    expect(blocker(['2'], 1)).toBeUndefined();
    expect(blocker(['7'], 8)).toBeUndefined();
    expect(findBlocker(command(9), firstBySubject(commands))).toBeUndefined();
  });
});

describe('a record whose server ID is known', () => {
  const write = command(1, { subject: site('1') });
  const dependent = command(2, { dependsOn: [{ ...site('1'), upTo: 1 }] });
  const isKnown = ({ id }: { id: string }) => id === '1';

  it('holds no command back', () => {
    expect(
      findBlocker(dependent, firstBySubject([write, dependent], isKnown)),
    ).toBeUndefined();
    expect(hasDependents(write, [write, dependent], isKnown)).toBe(false);
  });
});

describe('hasDependents', () => {
  const target = command(1, { subject: site('1') });
  const dependent = command(2, {
    dependsOn: [{ ...site('1'), upTo: 1 }],
  });

  it('finds who waits for the command', () => {
    expect(hasDependents(target, [target, dependent])).toBe(true);
  });

  it('ignores content older than the command and commands without a subject', () => {
    const later = command(3, { subject: site('1') });
    expect(hasDependents(later, [dependent, later])).toBe(false);
    expect(hasDependents(command(1), [dependent])).toBe(false);
  });
});
