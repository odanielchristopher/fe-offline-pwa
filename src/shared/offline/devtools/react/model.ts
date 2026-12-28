import type { EngineInspection, InspectedLane } from '../../engine/inspection';

import type { Entry } from './presentation/command-reason';
import { laneLabel } from './presentation/format';

/** One lane with its entries in send order. */
export type LaneView = Readonly<{
  key: string;
  lane: InspectedLane;
  label: string;
  entries: readonly Entry[];
  head: Entry;
}>;

/** The inspection, indexed for the panel. */
export type PanelModel = Readonly<{
  entries: readonly Entry[];
  byId: ReadonlyMap<string, Entry>;
  lanes: readonly LaneView[];
}>;

/** Lane identity for React keys and filters. The default lane is distinct. */
export const laneKey = (lane: string | null) =>
  lane === null ? '\u0000default' : lane;

/** Builds entries and lanes from the engine's decisions, without new rules. */
export function buildModel(inspection: EngineInspection): PanelModel {
  const sequences = new Map(
    inspection.commands.map(({ command }) => [command.id, command.sequence]),
  );
  const heads = new Set(inspection.lanes.map(({ headId }) => headId));
  const entries: Entry[] = inspection.commands.map((inspected) => ({
    ...inspected,
    label: laneLabel(inspected.lane, inspection.order),
    isHead: heads.has(inspected.command.id),
    blockerSequence:
      inspected.eligibility.state === 'queued'
        ? sequences.get(inspected.eligibility.blockerId)
        : undefined,
  }));
  const byId = new Map(entries.map((entry) => [entry.command.id, entry]));
  const lanes = inspection.lanes.map((lane) => {
    const laneEntries = lane.commandIds.map((id) => byId.get(id)!);
    return {
      key: laneKey(lane.lane),
      lane,
      label: laneLabel(lane.lane, inspection.order),
      entries: laneEntries,
      head: laneEntries[0],
    };
  });
  return { entries, byId, lanes };
}
