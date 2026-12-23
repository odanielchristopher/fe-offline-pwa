/** Where the session stands. `switching` covers sign-in, change and sign-out. */
export type TechnicianSessionStatus =
  'restoring' | 'signed-out' | 'switching' | 'signed-in';

export type TechnicianSessionSnapshot = Readonly<{
  status: TechnicianSessionStatus;
  /** The technician signed in, or the one being signed in while switching. */
  technicianId: string | null;
}>;

/** The part of the offline engine the session drives. */
export type OwnerTarget = {
  setOwner(owner: string | null): Promise<void>;
};

type SessionStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Simulated sign-in of a technician. The technician is the owner of the
 * offline queue, so signing in or changing technician calls `setOwner`.
 *
 * @remarks
 * Demonstration only: there is no authentication. The signed-in technician
 * is kept in `storage`, so a reload signs the same technician in again.
 */
export class TechnicianSession {
  private readonly owner: OwnerTarget;
  private readonly storage: SessionStorage;
  private readonly key: string;
  private readonly listeners = new Set<() => void>();
  private snapshot: TechnicianSessionSnapshot = {
    status: 'restoring',
    technicianId: null,
  };

  constructor(owner: OwnerTarget, storage: SessionStorage, key: string) {
    this.owner = owner;
    this.storage = storage;
    this.key = key;
  }

  getSnapshot = (): TechnicianSessionSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Signs in the technician stored on this device, if any. */
  async restore(): Promise<void> {
    const stored = this.storage.getItem(this.key);
    if (stored) {
      await this.signIn(stored);
    } else {
      this.set({ status: 'signed-out', technicianId: null });
    }
  }

  /** Makes `technicianId` the signed-in technician and owner of the queue. */
  async signIn(technicianId: string): Promise<void> {
    const before = this.snapshot;
    this.set({ status: 'switching', technicianId });
    try {
      await this.owner.setOwner(technicianId);
    } catch (error) {
      this.set(
        before.status === 'restoring'
          ? { status: 'signed-out', technicianId: null }
          : before,
      );
      throw error;
    }
    this.storage.setItem(this.key, technicianId);
    this.set({ status: 'signed-in', technicianId });
  }

  /** Signs out. The queue keeps no owner until the next sign-in. */
  async signOut(): Promise<void> {
    const before = this.snapshot;
    this.set({ status: 'switching', technicianId: null });
    try {
      await this.owner.setOwner(null);
    } catch (error) {
      this.set(before);
      throw error;
    }
    this.storage.removeItem(this.key);
    this.set({ status: 'signed-out', technicianId: null });
  }

  private set(snapshot: TechnicianSessionSnapshot): void {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener();
  }
}
