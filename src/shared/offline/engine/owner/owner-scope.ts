import type { OfflineStorage } from '../../storage/offline-storage';

/**
 * Port for data the package keeps per owner and can erase.
 *
 * @remarks
 * `engine.clearOwner(owner)` calls `clear` on every store given in the
 * engine's `owner.stores`. Data the application keeps on its own is the
 * application's responsibility.
 */
export abstract class OwnerScopedStore {
  /** Erases everything this store keeps for the owner. */
  abstract clear(owner: string): Promise<void>;
}

/** What `onChange` receives when a different owner arrives. */
export type OwnerChange = Readonly<{
  previous: string;
  next: string;
  /** Commands of the previous owner still stored on this device. */
  pendingCount: number;
}>;

/** Keep the previous owner's data apart, or erase it before the next starts. */
export type OwnerChangeAction = 'keep' | 'clear';

/** Configuration of an engine whose queue belongs to one user at a time. */
export type OwnerOptions = Readonly<{
  /**
   * What happens to the previous owner's data when another owner arrives.
   * There is no default: choose with the application's risk in mind.
   */
  onChange:
    | OwnerChangeAction
    | ((change: OwnerChange) => OwnerChangeAction | Promise<OwnerChangeAction>);
  /** Other stores with data per owner, cleared with the commands. */
  stores?: readonly OwnerScopedStore[];
}>;

const CONTROL = { collection: 'offline-engine', key: 'owner' } as const;

/**
 * The owner side of an engine: the current owner, the last one stored on the
 * device, the collection of each owner and the change policy.
 *
 * @remarks
 * The last owner is kept in a control record, so a change is noticed after a
 * reload. Signing out and in again with the same owner is not a change.
 */
export class OwnerScope {
  private readonly storage: OfflineStorage;
  private readonly options: OwnerOptions;
  current: string | null = null;

  constructor(storage: OfflineStorage, options: OwnerOptions) {
    const { onChange } = options;
    if (
      onChange !== 'keep' &&
      onChange !== 'clear' &&
      typeof onChange !== 'function'
    ) {
      throw new RangeError(
        'Offline owner onChange must be "keep", "clear" or a function.',
      );
    }
    this.storage = storage;
    this.options = options;
  }

  /** The storage collection of an owner's commands. */
  static collection(owner: string): string {
    return `commands:${encodeURIComponent(owner)}`;
  }

  /** Validates an identifier given to `setOwner` or `clearOwner`. */
  static validate(owner: string): void {
    if (typeof owner !== 'string' || owner === '') {
      throw new TypeError('An offline owner must be a non-empty string.');
    }
  }

  /** The last owner stored on this device, if any. */
  async last(): Promise<string | undefined> {
    return (
      await this.storage.get<{ owner: string }>(CONTROL.collection, CONTROL.key)
    )?.owner;
  }

  /** Stores the owner as the last one on this device. */
  async remember(owner: string): Promise<void> {
    await this.storage.set(CONTROL.collection, CONTROL.key, { owner });
  }

  /** Applies the configured policy to a change. */
  async decide(change: OwnerChange): Promise<OwnerChangeAction> {
    const { onChange } = this.options;
    const action =
      typeof onChange === 'function' ? await onChange(change) : onChange;
    if (action !== 'keep' && action !== 'clear') {
      throw new RangeError(
        `Offline owner onChange returned "${String(action)}" instead of "keep" or "clear".`,
      );
    }
    return action;
  }

  /** Clears every other store kept for the owner. */
  async clearStores(owner: string): Promise<void> {
    for (const store of this.options.stores ?? []) {
      await store.clear(owner);
    }
  }
}
