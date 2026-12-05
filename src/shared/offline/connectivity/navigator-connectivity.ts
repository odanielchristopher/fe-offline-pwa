import {
  ConnectivityMonitor,
  type ConnectivityStatus,
} from './connectivity-monitor';

type OnlineSource = { readonly onLine: boolean };

type ConnectivityEventTarget = {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
};

export type NavigatorConnectivityOptions = {
  /** Object exposing `onLine`. Defaults to `globalThis.navigator`. */
  navigator?: OnlineSource;
  /**
   * Target that emits `online` and `offline` events. Defaults to `globalThis`
   * (the window in a browser).
   */
  eventTarget?: ConnectivityEventTarget;
};

/**
 * Platform adapter that reports the browser's network state.
 *
 * @remarks
 * It mirrors `navigator.onLine` and the `online`/`offline` events. That state
 * only says whether the device has a network: a server can be unreachable
 * while it reports `online`. Use {@link HealthCheckConnectivity} when the API
 * itself must be reachable.
 *
 * Without a `navigator` (for example, outside a browser) it reports `online`.
 *
 * @example
 * ```ts
 * const network = new NavigatorConnectivity();
 * network.subscribe((status) => console.log(status));
 * ```
 */
export class NavigatorConnectivity extends ConnectivityMonitor {
  private readonly source: OnlineSource | undefined;
  private readonly eventTarget: ConnectivityEventTarget | undefined;
  private readonly handleOnline = () => {
    this.setStatus('online');
  };
  private readonly handleOffline = () => {
    this.setStatus('offline');
  };

  /**
   * @param options - Optional sources, mainly for tests and non-browser
   * environments.
   */
  constructor(options: NavigatorConnectivityOptions = {}) {
    const source = options.navigator ?? readGlobalNavigator();

    super(readStatus(source));
    this.source = source;
    this.eventTarget = options.eventTarget ?? readGlobalEventTarget();
  }

  /**
   * Returns the network status. While inactive it reads `navigator.onLine`
   * directly, so the value is never stale.
   *
   * @returns The current network status.
   */
  override getStatus(): ConnectivityStatus {
    if (!this.isActive()) {
      this.setStatus(readStatus(this.source));
    }

    return super.getStatus();
  }

  protected activate(): void {
    this.setStatus(readStatus(this.source));
    this.eventTarget?.addEventListener('online', this.handleOnline);
    this.eventTarget?.addEventListener('offline', this.handleOffline);
  }

  protected deactivate(): void {
    this.eventTarget?.removeEventListener('online', this.handleOnline);
    this.eventTarget?.removeEventListener('offline', this.handleOffline);
  }
}

function readStatus(source: OnlineSource | undefined): ConnectivityStatus {
  return source?.onLine === false ? 'offline' : 'online';
}

function readGlobalNavigator(): OnlineSource | undefined {
  return typeof navigator === 'undefined' ? undefined : navigator;
}

function readGlobalEventTarget(): ConnectivityEventTarget | undefined {
  return typeof globalThis.addEventListener === 'function'
    ? globalThis
    : undefined;
}
