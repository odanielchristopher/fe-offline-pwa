import type { CommandSubject } from '../commands/command';
import type { DependencySelector } from '../commands/command-dependencies';
import {
  checkSubject,
  type AddressSelectors,
} from '../commands/command-subject';

import type { CommandDefinition } from './command-registry';

type Selectors = Pick<CommandDefinition, 'subject' | 'lane' | 'dependsOn'>;

/**
 * Reads the subject, lane and dependencies that a definition declares.
 *
 * @remarks
 * A record keeps the ID this device gave it after the server gives another, so
 * content written with either one gets the same subject and lane. The payload
 * and a declared `lane` stay as they are.
 */
export class CommandSelectors {
  private readonly toLocal: (record: CommandSubject) => CommandSubject;

  constructor(toLocal: (record: CommandSubject) => CommandSubject) {
    this.toLocal = toLocal;
  }

  /** The subject and lane selectors, by command ID. */
  address({ subject, lane }: Selectors): AddressSelectors {
    return {
      subject:
        subject &&
        ((payload, commandId) =>
          this.toLocal(checkSubject(subject(payload, { commandId })))),
      lane: lane && ((payload, commandId) => lane(payload, { commandId })),
    };
  }

  /** The dependency selector, by command ID. */
  dependencies({ dependsOn }: Selectors): DependencySelector | undefined {
    return (
      dependsOn &&
      ((payload, commandId) => {
        const records = dependsOn(payload, { commandId });
        // Anything else is rejected by who reads the list.
        return Array.isArray(records)
          ? records.map((record) => this.toLocal(checkSubject(record)))
          : records;
      })
    );
  }

  /** The records a payload names, with the IDs written in it. */
  named(
    { subject, dependsOn }: Selectors,
    payload: unknown,
    commandId: string,
  ): readonly CommandSubject[] {
    return [
      ...(subject ? [subject(payload, { commandId })] : []),
      ...(dependsOn?.(payload, { commandId }) ?? []),
    ];
  }
}
