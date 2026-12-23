import type { FailureKind } from '../../commands/command';
import { positiveInteger } from '../../shared/positive-integer';

import {
  SingleCommandTransport,
  type SyncDispatch,
  type SyncResult,
  type SyncTransport,
} from './sync-transport';

/** A transport result, optionally with a failure kind decided here. */
export type DispatchOutcome = SyncResult & { kind?: FailureKind };

/**
 * Sends a batch through the transport and returns one outcome per item.
 *
 * @remarks
 * A rejected send fails every item with the thrown error. A response that does
 * not contain exactly one valid result per command ID fails every item as
 * `transient`, since the server state is unknown.
 */
export class TransportDispatcher {
  private readonly transport: SyncTransport;
  readonly limit: number;

  constructor(transport: SyncTransport = new SingleCommandTransport()) {
    this.transport = transport;
    this.limit = positiveInteger(transport.limit, 'Transport limit');
  }

  /** Returns outcomes in the same order as `items`. */
  async send(items: readonly SyncDispatch[]): Promise<DispatchOutcome[]> {
    let results: readonly SyncResult[];
    try {
      results = await this.transport.send(items);
    } catch (error) {
      return items.map(({ command }) => ({
        id: command.id,
        status: 'error',
        error,
      }));
    }
    const byId = new Map(
      Array.isArray(results)
        ? results
            .filter(
              (result) =>
                result &&
                (result.status === 'success'
                  ? 'result' in result
                  : result.status === 'error' && 'error' in result),
            )
            .map((result: SyncResult) => [result.id, result])
        : [],
    );
    if (
      results?.length !== items.length ||
      byId.size !== items.length ||
      items.some(({ command }) => !byId.has(command.id))
    ) {
      return items.map(({ command }) => ({
        id: command.id,
        status: 'error',
        kind: 'transient',
        error: new Error(
          'Sync transport must return one result per command ID.',
        ),
      }));
    }
    return items.map(({ command }) => byId.get(command.id)!);
  }
}
