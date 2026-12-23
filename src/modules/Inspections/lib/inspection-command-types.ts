/** Stable command types of the Inspections module. */
export const InspectionCommandType = {
  CREATE: 'inspections.create',
  ANSWER: 'inspections.answer',
  COMPLETE: 'inspections.complete',
} as const;

export type InspectionCommandType =
  (typeof InspectionCommandType)[keyof typeof InspectionCommandType];

/** One lane per inspection: its writes go in order, others do not wait. */
export function inspectionLane(uid: string): string {
  return `inspection:${uid}`;
}

/** The inspection a command of this module refers to, if it is one. */
export function commandInspectionUid(command: {
  type: string;
  payload: unknown;
}): string | undefined {
  const types: readonly string[] = Object.values(InspectionCommandType);
  if (!types.includes(command.type)) return undefined;
  const { payload } = command;
  return typeof payload === 'object' &&
    payload !== null &&
    'uid' in payload &&
    typeof payload.uid === 'string'
    ? payload.uid
    : undefined;
}
