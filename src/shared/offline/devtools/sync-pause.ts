import { SyncPauseSource } from '../engine/sync/sync-pause-source';
import { ListenerSet } from '../shared/listener-set';

/** In-memory pause switch for new dispatches from one command engine. */
export class SyncPause extends SyncPauseSource {
  private paused = false;
  private readonly listeners = new ListenerSet();

  /** Reads whether new dispatches are paused. */
  getSnapshot = (): boolean => this.paused;

  /** Subscribes to pause changes. */
  subscribe = (listener: () => void): (() => void) =>
    this.listeners.add(listener);

  /** Pauses or resumes new dispatches without changing connectivity. */
  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.listeners.notify();
  }
}
