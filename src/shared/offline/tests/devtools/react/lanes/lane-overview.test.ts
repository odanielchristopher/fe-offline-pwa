import { describe, expect, it } from 'vitest';

import {
  laneTrail,
  overviewLanes,
  sortBySeverity,
} from '../../../../devtools/react/lanes/lane-overview';
import { entry, laneView } from '../fixtures';

const labels = (lanes: readonly { label: string }[]) =>
  lanes.map(({ label }) => label);

const filter = { query: '', problemsOnly: false, fifo: false };

describe('sortBySeverity', () => {
  it('puts the most severe first and keeps head order among equals', () => {
    const lanes = [
      laneView('ready-1', 1, 'ready'),
      laneView('failed', 2, 'failed'),
      laneView('ready-0', 0, 'ready'),
      laneView('backoff', 3, 'backoff'),
    ];

    expect(labels(sortBySeverity(lanes))).toEqual([
      'failed',
      'backoff',
      'ready-0',
      'ready-1',
    ]);
  });
});

describe('overviewLanes', () => {
  const lanes = [
    laneView('user:7', 1, 'failed', 2),
    laneView('user:8', 2, 'backoff', 1),
    laneView('order:1', 3, 'ready', 1),
  ];

  it('searches the label ignoring case and spaces', () => {
    const overview = overviewLanes(lanes, { ...filter, query: '  USER ' });

    expect(overview.search).toBe('user');
    expect(labels(overview.visible)).toEqual(['user:7', 'user:8']);
  });

  it('keeps blocked and retrying lanes when only problems are asked', () => {
    const overview = overviewLanes(lanes, { ...filter, problemsOnly: true });

    expect(labels(overview.visible)).toEqual(['user:7', 'user:8']);
  });

  it('ignores search and filter in global FIFO', () => {
    const overview = overviewLanes(lanes, {
      query: 'nothing',
      problemsOnly: true,
      fifo: true,
    });

    expect(overview.search).toBe('');
    expect(overview.visible).toHaveLength(3);
  });

  it('counts blocked and retrying lanes over all of them', () => {
    const overview = overviewLanes(
      [...lanes, laneView('user:9', 4, 'waiting-for-handler')],
      { ...filter, query: 'order' },
    );

    expect(overview.blocked).toBe(2);
    expect(overview.retrying).toBe(1);
  });

  it('groups two or more healthy one-command lanes', () => {
    const overview = overviewLanes(
      [
        laneView('user:7', 1, 'failed'),
        laneView('a', 2, 'ready'),
        laneView('b', 3, 'paused'),
      ],
      filter,
    );

    expect(labels(overview.cards)).toEqual(['user:7']);
    expect(labels(overview.healthy)).toEqual(['b', 'a']);
  });

  it('does not group a single healthy lane or while searching', () => {
    const single = overviewLanes(
      [laneView('user:7', 1, 'failed'), laneView('a', 2, 'ready')],
      filter,
    );
    const searching = overviewLanes(
      [laneView('a', 1, 'ready'), laneView('ab', 2, 'ready')],
      { ...filter, query: 'a' },
    );

    expect(single.healthy).toEqual([]);
    expect(single.cards).toHaveLength(2);
    expect(searching.healthy).toEqual([]);
    expect(searching.cards).toHaveLength(2);
  });
});

describe('laneTrail', () => {
  const entries = (count: number) =>
    Array.from({ length: count }, (_, index) =>
      entry(index + 1, index ? 'queued' : 'failed'),
    );

  it('shows every command of a short lane', () => {
    expect(laneTrail(entries(5))).toEqual({ items: entries(5), hidden: 0 });
  });

  it('folds a long lane into the head, two more, a gap and the last', () => {
    const long = entries(7);
    const { items, hidden } = laneTrail(long);

    expect(items).toEqual([long[0], long[1], long[2], 'gap', long[6]]);
    expect(hidden).toBe(3);
  });
});
