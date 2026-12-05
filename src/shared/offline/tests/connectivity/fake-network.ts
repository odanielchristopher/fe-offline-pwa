import {
  ConnectivityMonitor,
  type ConnectivityStatus,
} from '../../connectivity/connectivity-monitor';

/** Connectivity monitor controlled by the test. */
export class FakeNetwork extends ConnectivityMonitor {
  activations = 0;
  deactivations = 0;

  constructor(status: ConnectivityStatus = 'online') {
    super(status);
  }

  set(status: ConnectivityStatus): void {
    this.setStatus(status);
  }

  protected activate(): void {
    this.activations += 1;
  }

  protected deactivate(): void {
    this.deactivations += 1;
  }
}
