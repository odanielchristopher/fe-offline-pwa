import type { Command } from '../commands/command';
import type { CommandQueue } from '../commands/command-queue';
import { decodePayload, encodePayload } from '../commands/command-records';
import {
  sameAddress,
  selectAddress,
  type CommandAddress,
} from '../commands/command-subject';

import type { CommandEditor } from './command-editor';
import type { CommandCompaction, CommandRegistry } from './command-registry';
import type { CommandSelectors } from './command-selectors';
import type { RecordLifecycle } from './lifecycle/record-lifecycle';

/** What a command compactor reads and changes. */
export type CommandCompactorOptions = Readonly<{
  queue: CommandQueue;
  registry: CommandRegistry;
  selectors: CommandSelectors;
  editor: Pick<CommandEditor, 'refusal' | 'fits' | 'replace'>;
  lifecycle: Pick<RecordLifecycle, 'canHandle' | 'retryRefusal'>;
  order: 'fifo' | 'lanes';
  generateId: () => string;
}>;

/**
 * Merges a new write into a queued command that was never sent, when its type
 * declares `compact`.
 *
 * @remarks
 * Runs inside the engine's operation queue; the writer wraps the calls.
 */
export class CommandCompactor {
  private readonly queue: CommandQueue;
  private readonly registry: CommandRegistry;
  private readonly selectors: CommandSelectors;
  private readonly editor: CommandCompactorOptions['editor'];
  private readonly lifecycle: CommandCompactorOptions['lifecycle'];
  private readonly order: 'fifo' | 'lanes';
  private readonly generateId: () => string;

  constructor(options: CommandCompactorOptions) {
    this.queue = options.queue;
    this.registry = options.registry;
    this.selectors = options.selectors;
    this.editor = options.editor;
    this.lifecycle = options.lifecycle;
    this.order = options.order;
    this.generateId = options.generateId;
  }

  /**
   * Stores the write in the last command that accepts it and returns that
   * command, or `undefined` when the write needs a command of its own.
   */
  async compact(type: string, payload: unknown): Promise<Command | undefined> {
    const definition = this.registry.get(type);
    if (!definition?.compact) return undefined;
    const encoded = encodePayload(payload);
    // The address the write would have by itself, so a subject taken from the
    // command ID never matches another command.
    const address = selectAddress(
      decodePayload(encoded),
      this.generateId(),
      this.selectors.address(definition),
    );
    for (const command of this.candidates(type, address)) {
      const merged = merge(definition.compact, command, encoded);
      if (merged === undefined) continue;
      // Joined, it could wait for a command that waits for it.
      return this.editor.fits(command, merged)
        ? this.editor.replace(command, merged)
        : undefined;
    }
    return undefined;
  }

  /**
   * The commands the write may join, from the end of its lane. Stops at the
   * first one it cannot pass without changing the order of the lane.
   */
  private *candidates(
    type: string,
    address: CommandAddress,
  ): Generator<Command> {
    const commands = this.queue.list();
    for (let index = commands.length - 1; index >= 0; index -= 1) {
      const command = commands[index]!;
      if (this.order === 'lanes' && command.lane !== address.lane) {
        // Still waiting for its type, it may belong to this lane.
        if (command.lane === undefined && !this.lifecycle.canHandle(command)) {
          return;
        }
        continue;
      }
      if (
        command.type !== type ||
        !sameAddress(command, address) ||
        command.status !== 'pending' ||
        command.attempts > 0 ||
        this.editor.refusal(command) ||
        // Only an explicit edit renews a command past its validity.
        this.lifecycle.retryRefusal(command)
      ) {
        return;
      }
      yield command;
    }
  }
}

/** The content of both writes, or `undefined` to keep them apart. */
function merge(
  compact: CommandCompaction,
  command: Command,
  encodedNext: string,
): unknown {
  const next = decodePayload(encodedNext);
  if (compact === 'latest') return next;
  // A copy, so the function cannot change the command in the queue.
  const previous = decodePayload(encodePayload(command.payload));
  const merged = compact(previous, next);
  if (merged === undefined) return undefined;
  if (typeof (merged as PromiseLike<unknown> | null)?.then === 'function') {
    throw new TypeError(
      `The compact function of offline command type "${command.type}" must be synchronous.`,
    );
  }
  return decodePayload(encodePayload(merged));
}
