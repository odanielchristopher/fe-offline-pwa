/**
 * Port that pauses new dispatches without changing real connectivity.
 *
 * @remarks
 * Commands already sending finish normally. While paused, ready heads are
 * reported with the `paused` eligibility state.
 */
export abstract class SyncPauseSource {
  /** Tells whether new dispatches are paused. */
  abstract getSnapshot(): boolean;

  /** Observes pause changes. Returns a function that unsubscribes. */
  abstract subscribe(listener: () => void): () => void;
}
