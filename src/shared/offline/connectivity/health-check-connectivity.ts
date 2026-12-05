import {
  ConnectivityMonitor,
  type ConnectivityStatus,
} from './connectivity-monitor';
import { NavigatorConnectivity } from './navigator-connectivity';

type FetchFunction = (
  input: string | URL,
  init?: RequestInit,
) => Promise<Response>;

export type HealthCheckConnectivityOptions = {
  /** Endpoint requested to verify that the API is reachable. */
  url: string | URL;
  /** Delay between checks while active, in milliseconds. Defaults to 30,000. */
  interval?: number;
  /** Time before a check is considered failed, in milliseconds. Defaults to 5,000. */
  timeout?: number;
  /**
   * Decides whether a response means the API is healthy. Defaults to
   * `response.ok` (status 200–299).
   */
  isHealthy?: (response: Response) => boolean;
  /**
   * Monitor of the device network. While it reports `offline`, no request is
   * made. Defaults to a new {@link NavigatorConnectivity}.
   */
  network?: ConnectivityMonitor;
  /** Fetch implementation. Defaults to the global `fetch`. */
  fetch?: FetchFunction;
};

const DEFAULT_INTERVAL = 30_000;
const DEFAULT_TIMEOUT = 5_000;

/**
 * Platform adapter that reports whether an API endpoint is reachable.
 *
 * @remarks
 * It combines two sources:
 *
 * 1. the device network, from the `network` monitor: when it is offline the
 *    status is `offline` immediately and no request is made;
 * 2. a request to `url`: while the network is online, the API is `online`
 *    only if the response passes `isHealthy` within `timeout`.
 *
 * Checks run when the monitor is activated, when the network comes back and
 * every `interval` milliseconds while active. Call {@link check} to verify
 * immediately, for example after a request fails. Concurrent calls share the
 * same request.
 *
 * Until the first check finishes, the status follows the network. A failure
 * in `fetch` or `isHealthy` counts as `offline`; it is never thrown.
 *
 * @example
 * ```ts
 * const connectivity = new HealthCheckConnectivity({
 *   url: 'https://api.example.com/health',
 *   interval: 15_000,
 * });
 * ```
 */
export class HealthCheckConnectivity extends ConnectivityMonitor {
  private readonly url: string | URL;
  private readonly interval: number;
  private readonly timeout: number;
  private readonly isHealthy: (response: Response) => boolean;
  private readonly network: ConnectivityMonitor;
  private readonly fetchFunction: FetchFunction | undefined;
  private unsubscribeNetwork?: () => void;
  private nextCheckTimer?: ReturnType<typeof setTimeout>;
  private inFlightCheck?: Promise<ConnectivityStatus>;

  /**
   * @param options - Endpoint, timing, health rule and dependencies.
   */
  constructor(options: HealthCheckConnectivityOptions) {
    const network = options.network ?? new NavigatorConnectivity();

    super(network.getStatus());
    this.url = options.url;
    this.interval = Math.max(0, options.interval ?? DEFAULT_INTERVAL);
    this.timeout = Math.max(0, options.timeout ?? DEFAULT_TIMEOUT);
    this.isHealthy = options.isHealthy ?? ((response) => response.ok);
    this.network = network;
    this.fetchFunction = options.fetch;
  }

  /**
   * Verifies connectivity now and updates the status.
   *
   * @returns The resulting status. When the network is offline it resolves to
   * `offline` without making a request.
   */
  check(): Promise<ConnectivityStatus> {
    if (!this.network.isOnline()) {
      this.cancelScheduledCheck();
      this.setStatus('offline');
      return Promise.resolve('offline');
    }

    this.inFlightCheck ??= this.probe().then((probed) => {
      // The network may have dropped while the request was in flight.
      const status = this.network.isOnline() ? probed : 'offline';

      this.inFlightCheck = undefined;
      this.setStatus(status);
      this.scheduleNextCheck();
      return status;
    });

    return this.inFlightCheck;
  }

  protected activate(): void {
    this.unsubscribeNetwork = this.network.subscribe(() => {
      void this.check();
    });
    void this.check();
  }

  protected deactivate(): void {
    this.unsubscribeNetwork?.();
    this.unsubscribeNetwork = undefined;
    this.cancelScheduledCheck();
  }

  private async probe(): Promise<ConnectivityStatus> {
    const fetchFunction =
      this.fetchFunction ?? globalThis.fetch.bind(globalThis);
    const controller = new AbortController();
    const timeoutTimer = setTimeout(() => {
      controller.abort();
    }, this.timeout);

    try {
      const response = await fetchFunction(this.url, {
        cache: 'no-store',
        signal: controller.signal,
      });

      return this.isHealthy(response) ? 'online' : 'offline';
    } catch {
      return 'offline';
    } finally {
      clearTimeout(timeoutTimer);
    }
  }

  private scheduleNextCheck(): void {
    this.cancelScheduledCheck();

    if (!this.isActive() || !this.network.isOnline()) {
      return;
    }

    this.nextCheckTimer = setTimeout(() => {
      this.nextCheckTimer = undefined;
      void this.check();
    }, this.interval);
  }

  private cancelScheduledCheck(): void {
    if (this.nextCheckTimer !== undefined) {
      clearTimeout(this.nextCheckTimer);
      this.nextCheckTimer = undefined;
    }
  }
}
