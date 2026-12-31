import { filterBySubject, type Command } from '@shared/offline';

import type { CreateInspectionPayload } from '../types';

import {
  InspectionCommandType,
  inspectionSubject,
} from './inspection-command-types';

/**
 * The creation of an inspection, while it has never left the device.
 *
 * @remarks
 * This is the module's rule for changing the site. After an attempt the server
 * may already have the inspection, and sending the edited creation could
 * create a second one. One whose site was discarded before being sent is
 * waiting exactly for this change.
 */
export function findUnsentCreation(
  commands: readonly Command[],
  uid: string,
): Command<CreateInspectionPayload> | undefined {
  return filterBySubject(commands, inspectionSubject(uid)).find(
    ({ type, status, attempts, lastError }) =>
      type === InspectionCommandType.CREATE &&
      attempts === 0 &&
      (status === 'pending' || lastError?.kind === 'dependency'),
  ) as Command<CreateInspectionPayload> | undefined;
}
