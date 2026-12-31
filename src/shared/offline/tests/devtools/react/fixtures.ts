import type { Command } from '../../../commands/command';
import type { LaneView } from '../../../devtools/react/model';
import type { Entry } from '../../../devtools/react/presentation/command-reason';
import type { CommandEligibility } from '../../../engine/inspection';

type State = CommandEligibility['state'];

function eligibility(state: State): CommandEligibility {
  switch (state) {
    case 'queued':
    case 'waiting-for-dependency':
      return { state, blockerId: 'head' };
    case 'backoff':
      return { state, nextAttemptAt: 30_000 };
    case 'waiting-for-handler':
      return { state, reason: 'missing-type' };
    default:
      return { state };
  }
}

/** A panel entry in the given state; the head of its lane unless queued. */
export function entry(
  sequence: number,
  state: State,
  patch: Partial<Command> = {},
  lane: string | null = 'a',
): Entry {
  return {
    command: {
      id: `c${sequence}`,
      type: 'save',
      payload: null,
      status: state === 'failed' ? 'failed' : 'pending',
      attempts: 0,
      createdAt: 0,
      sequence,
      ...patch,
    },
    lane,
    hasHandler: state !== 'waiting-for-handler',
    eligibility: eligibility(state),
    label: lane ?? 'Faixa padrão',
    isHead: state !== 'queued',
    blockerSequence:
      state === 'queued' || state === 'waiting-for-dependency' ? 1 : undefined,
  };
}

/** A lane whose head is in `state`, followed by `behind` queued commands. */
export function laneView(
  label: string,
  sequence: number,
  state: State,
  behind = 0,
): LaneView {
  const head = entry(sequence, state, {}, label);
  const entries = [
    head,
    ...Array.from({ length: behind }, (_, index) =>
      entry(sequence * 100 + index + 1, 'queued', {}, label),
    ),
  ];
  return {
    key: label,
    label,
    head,
    entries,
    lane: {
      lane: label,
      headId: head.command.id,
      commandIds: entries.map(({ command }) => command.id),
      state,
    },
  };
}
