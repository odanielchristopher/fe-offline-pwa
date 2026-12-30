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
 * create a second one.
 */
export function findUnsentCreation(
  commands: readonly Command[],
  uid: string,
): Command<CreateInspectionPayload> | undefined {
  return filterBySubject(commands, inspectionSubject(uid)).find(
    ({ type, status, attempts }) =>
      type === InspectionCommandType.CREATE &&
      status === 'pending' &&
      attempts === 0,
  ) as Command<CreateInspectionPayload> | undefined;
}
