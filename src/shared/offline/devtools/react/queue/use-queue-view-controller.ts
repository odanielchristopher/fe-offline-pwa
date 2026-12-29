import { useState } from 'react';

import type { PanelModel } from '../model';

type Input = Readonly<{
  model: PanelModel;
  selectedId?: string;
}>;

/** Lanes or commands view, the lane filter and the selected entry. */
export function useQueueViewController({ model, selectedId }: Input) {
  const [view, setView] = useState<'lanes' | 'commands'>('lanes');
  const [laneFilter, setLaneFilter] = useState<string>();
  return {
    view,
    setView,
    lane: model.lanes.find(({ key }) => key === laneFilter),
    entry: selectedId ? model.byId.get(selectedId) : undefined,
    /** Lists the commands of one lane, from the trail's "⋯ N". */
    openLane: (key: string) => {
      setLaneFilter(key);
      setView('commands');
    },
    clearLane: () => setLaneFilter(undefined),
  };
}
