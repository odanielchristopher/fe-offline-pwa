import { useState } from 'react';

import type { LaneView } from '../model';
import { laneTotals } from '../presentation/command-reason';

import { overviewLanes } from './lane-overview';

type Input = Readonly<{
  lanes: readonly LaneView[];
  order: 'fifo' | 'lanes';
}>;

/** Search, problem filter and the healthy group of the lane list. */
export function useLaneListController({ lanes, order }: Input) {
  const [query, setQuery] = useState('');
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [showHealthy, setShowHealthy] = useState(false);
  const fifo = order === 'fifo';
  const overview = overviewLanes(lanes, { query, problemsOnly, fifo });

  return {
    fifo,
    query,
    setQuery,
    problemsOnly,
    toggleProblemsOnly: () => setProblemsOnly(!problemsOnly),
    showHealthy,
    toggleHealthy: () => setShowHealthy(!showHealthy),
    clearFilters: () => {
      setQuery('');
      setProblemsOnly(false);
    },
    overview,
    totals: laneTotals(
      overview.sorted.length,
      overview.blocked,
      overview.retrying,
    ),
  };
}
