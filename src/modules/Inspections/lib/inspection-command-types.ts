import { Entity } from '@shared/config/entity';
import type { CommandSubject } from '@shared/offline';

/** Stable command types of the Inspections module. */
export const InspectionCommandType = {
  CREATE: 'inspections.create',
  ANSWER: 'inspections.answer',
  COMPLETE: 'inspections.complete',
} as const;

export type InspectionCommandType =
  (typeof InspectionCommandType)[keyof typeof InspectionCommandType];

/** What every command of this module changes: one inspection, in one lane. */
export function inspectionSubject(uid: string): CommandSubject {
  return { entity: Entity.INSPECTION, id: uid };
}
