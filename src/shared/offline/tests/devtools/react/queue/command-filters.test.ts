import { describe, expect, it } from 'vitest';

import { filterCommands } from '../../../../devtools/react/queue/command-filters';
import { entry } from '../fixtures';

const entries = [
  entry(1, 'failed'),
  entry(2, 'queued'),
  entry(3, 'queued'),
  entry(4, 'ready', {}, 'b'),
];

describe('filterCommands', () => {
  it('offers all first, then each present state by severity', () => {
    expect(filterCommands(entries, 'all').options).toEqual([
      { key: 'all', count: 4 },
      { key: 'failed', count: 1 },
      { key: 'ready', count: 1 },
      { key: 'queued', count: 2 },
    ]);
  });

  it('keeps only the commands in the chosen state', () => {
    const { active, rows } = filterCommands(entries, 'queued');

    expect(active).toBe('queued');
    expect(rows.map(({ command }) => command.sequence)).toEqual([2, 3]);
  });

  it('falls back to all when no command is left in the chosen state', () => {
    const { active, rows } = filterCommands(entries, 'backoff');

    expect(active).toBe('all');
    expect(rows).toHaveLength(4);
  });

  it('offers only all for an empty list', () => {
    expect(filterCommands([], 'all')).toEqual({
      active: 'all',
      rows: [],
      options: [{ key: 'all', count: 0 }],
    });
  });
});
