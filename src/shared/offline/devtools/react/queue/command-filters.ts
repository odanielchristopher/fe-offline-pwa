import type { Entry } from '../presentation/command-reason';
import { SEVERITY, type State } from '../presentation/states';

/** A state, or every command. */
export type StateFilter = State | 'all';

/** Rows and filter options for the chosen state. */
export type CommandFilters = Readonly<{
  /** The chosen filter, or `all` when no command is left in that state. */
  active: StateFilter;
  rows: readonly Entry[];
  /** `all` first, then each state present, most severe first. */
  options: readonly Readonly<{ key: StateFilter; count: number }>[];
}>;

/** Counts the commands by state and keeps those in the chosen one. */
export function filterCommands(
  entries: readonly Entry[],
  chosen: StateFilter,
): CommandFilters {
  const counts = new Map<State, number>();
  for (const { eligibility } of entries) {
    counts.set(eligibility.state, (counts.get(eligibility.state) ?? 0) + 1);
  }
  const active = chosen !== 'all' && !counts.has(chosen) ? 'all' : chosen;
  return {
    active,
    rows: entries.filter(
      ({ eligibility }) => active === 'all' || eligibility.state === active,
    ),
    options: [
      { key: 'all', count: entries.length },
      ...SEVERITY.filter((state) => counts.has(state)).map((state) => ({
        key: state,
        count: counts.get(state)!,
      })),
    ],
  };
}
