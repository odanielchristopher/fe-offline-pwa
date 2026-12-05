import { onlineManager as defaultOnlineManager } from '@tanstack/react-query';

import type { ConnectivityMonitor } from '../../connectivity/connectivity-monitor';

/** Part of TanStack Query's `onlineManager` used by the bridge. */
type OnlineManagerLike = {
  setEventListener(
    setup: (setOnline: (online: boolean) => void) => (() => void) | undefined,
  ): void;
};

/**
 * Integration adapter that makes TanStack Query follow a
 * {@link ConnectivityMonitor}.
 *
 * @remarks
 * It uses `onlineManager.setEventListener`, TanStack Query's public extension
 * point for connectivity detection. TanStack runs the setup right away, so the
 * monitor is activated by {@link TanStackConnectivityBridge.connect}. From then
 * on TanStack keeps its own lifecycle: it releases the monitor when nothing
 * listens to the online manager anymore and activates it again when something
 * does. Nothing in TanStack is replaced or patched.
 *
 * The monitor replaces TanStack's default `online`/`offline` window listeners.
 * Queries and mutations with `networkMode: 'online'` then pause whenever the
 * monitor reports `offline`, including when the network is up but the API is
 * unreachable.
 *
 * @example
 * ```ts
 * const connectivity = new HealthCheckConnectivity({ url: '/health' });
 *
 * new TanStackConnectivityBridge(connectivity).connect();
 * ```
 */
export class TanStackConnectivityBridge {
  private readonly monitor: ConnectivityMonitor;
  private readonly onlineManager: OnlineManagerLike;

  /**
   * @param monitor - Source of connectivity for TanStack Query.
   * @param onlineManager - TanStack Query's online manager. Defaults to the one
   * exported by `@tanstack/react-query`.
   */
  constructor(
    monitor: ConnectivityMonitor,
    onlineManager: OnlineManagerLike = defaultOnlineManager,
  ) {
    this.monitor = monitor;
    this.onlineManager = onlineManager;
  }

  /**
   * Installs the monitor as TanStack Query's connectivity source.
   *
   * @remarks
   * The current status is applied immediately. Calling
   * `onlineManager.setEventListener` again later replaces this bridge and
   * unsubscribes it from the monitor.
   */
  connect(): void {
    this.onlineManager.setEventListener((setOnline) => {
      setOnline(this.monitor.isOnline());

      return this.monitor.subscribe((status) => {
        setOnline(status === 'online');
      });
    });
  }
}
