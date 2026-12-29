// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useLaneListController } from '../../../../devtools/react/lanes/use-lane-list-controller';
import { laneView } from '../fixtures';

const lanes = [
  laneView('user:7', 1, 'failed', 1),
  laneView('user:8', 2, 'backoff'),
  laneView('order:1', 3, 'ready', 1),
];

describe('useLaneListController', () => {
  it('summarizes every lane, whatever the filter', () => {
    const { result } = renderHook(() =>
      useLaneListController({ lanes, order: 'lanes' }),
    );

    act(() => result.current.setQuery('order'));

    expect(result.current.overview.visible).toHaveLength(1);
    expect(result.current.totals).toBe(
      '3 faixas · 1 bloqueada · 1 em nova tentativa',
    );
  });

  it('clears the search and the problem filter together', () => {
    const { result } = renderHook(() =>
      useLaneListController({ lanes, order: 'lanes' }),
    );

    act(() => {
      result.current.setQuery('nothing');
      result.current.toggleProblemsOnly();
    });
    expect(result.current.overview.visible).toHaveLength(0);

    act(() => result.current.clearFilters());

    expect(result.current.query).toBe('');
    expect(result.current.problemsOnly).toBe(false);
    expect(result.current.overview.visible).toHaveLength(3);
  });

  it('opens and closes the healthy group', () => {
    const { result } = renderHook(() =>
      useLaneListController({ lanes, order: 'lanes' }),
    );

    act(() => result.current.toggleHealthy());
    expect(result.current.showHealthy).toBe(true);
    act(() => result.current.toggleHealthy());
    expect(result.current.showHealthy).toBe(false);
  });

  it('reports global FIFO', () => {
    const { result } = renderHook(() =>
      useLaneListController({ lanes, order: 'fifo' }),
    );

    expect(result.current.fifo).toBe(true);
  });
});
