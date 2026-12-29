import { useState } from 'react';

import type { LaneView } from '../model';
import type { Entry } from '../presentation/command-reason';

import { filterCommands, type StateFilter } from './command-filters';

type Input = Readonly<{
  entries: readonly Entry[];
  /** When set, only the commands of this lane are listed. */
  lane?: LaneView;
}>;

/** The state chosen in the command list and the rows it keeps. */
export function useCommandListController({ entries, lane }: Input) {
  const [filter, setFilter] = useState<StateFilter>('all');
  return {
    ...filterCommands(lane ? lane.entries : entries, filter),
    choose: setFilter,
  };
}
