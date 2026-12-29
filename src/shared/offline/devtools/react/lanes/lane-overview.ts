import type { LaneView } from '../model';
import type { Entry } from '../presentation/command-reason';
import { isBlocked, isProblem, SEVERITY } from '../presentation/states';

/** Lanes up to this size show every command; longer ones show a trail. */
export const MAX_CHIPS = 5;

/** Search and filter typed in the lane list. */
export type LaneFilter = Readonly<{
  query: string;
  problemsOnly: boolean;
  /** Global FIFO has a single lane: search and filter do not apply. */
  fifo: boolean;
}>;

/** What the lane list shows for a filter. */
export type LaneOverview = Readonly<{
  /** Normalized search; empty when there is none or in global FIFO. */
  search: string;
  /** Every lane, most severe first. */
  sorted: readonly LaneView[];
  /** Lanes left after search and filter. */
  visible: readonly LaneView[];
  /** Visible lanes shown as cards; the grouped healthy ones are left out. */
  cards: readonly LaneView[];
  /** Healthy one-command lanes folded into a group; empty when not grouped. */
  healthy: readonly LaneView[];
  blocked: number;
  retrying: number;
}>;

/** Most severe first; equal states keep the order of their heads. */
export function sortBySeverity(lanes: readonly LaneView[]): LaneView[] {
  return [...lanes].sort(
    (a, b) =>
      SEVERITY.indexOf(a.lane.state) - SEVERITY.indexOf(b.lane.state) ||
      a.head.command.sequence - b.head.command.sequence,
  );
}

/** Sorts, searches, filters and groups the lanes for the list. */
export function overviewLanes(
  lanes: readonly LaneView[],
  { query, problemsOnly, fifo }: LaneFilter,
): LaneOverview {
  const search = fifo ? '' : query.trim().toLowerCase();
  const sorted = sortBySeverity(lanes);
  let visible = sorted;
  if (search)
    visible = visible.filter(({ label }) =>
      label.toLowerCase().includes(search),
    );
  if (problemsOnly && !fifo)
    visible = visible.filter(({ lane }) => isProblem(lane.state));

  const healthy = visible.filter(
    ({ entries, lane }) =>
      entries.length === 1 &&
      (lane.state === 'ready' || lane.state === 'paused'),
  );
  const grouped = !fifo && !search && healthy.length >= 2;
  return {
    search,
    sorted,
    visible,
    cards: grouped
      ? visible.filter((lane) => !healthy.includes(lane))
      : visible,
    healthy: grouped ? healthy : [],
    blocked: sorted.filter(({ lane }) => isBlocked(lane.state)).length,
    retrying: sorted.filter(({ lane }) => lane.state === 'backoff').length,
  };
}

/** Commands shown on a card: all of them, or the head, two more, a gap and the last. */
export function laneTrail(entries: readonly Entry[]): Readonly<{
  items: readonly (Entry | 'gap')[];
  hidden: number;
}> {
  if (entries.length <= MAX_CHIPS) return { items: entries, hidden: 0 };
  return {
    items: [...entries.slice(0, 3), 'gap', entries[entries.length - 1]],
    hidden: entries.length - (MAX_CHIPS - 1),
  };
}
