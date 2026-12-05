import { describe, expect, it } from 'vitest';

import { TanStackConnectivityBridge } from '../../../integrations/tanstack-query/tanstack-connectivity-bridge';
import { FakeNetwork } from '../../connectivity/fake-network';

/** Mirrors how TanStack Query's onlineManager drives its event listener. */
class FakeOnlineManager {
  online = true;
  private cleanup?: () => void;

  setEventListener(
    setup: (setOnline: (online: boolean) => void) => (() => void) | undefined,
  ): void {
    this.cleanup?.();
    this.cleanup = setup((online) => {
      this.online = online;
    });
  }

  replaceListener(): void {
    this.setEventListener(() => undefined);
  }
}

describe('TanStackConnectivityBridge', () => {
  it('applies the current status and every change to the online manager', () => {
    const monitor = new FakeNetwork('offline');
    const onlineManager = new FakeOnlineManager();

    new TanStackConnectivityBridge(monitor, onlineManager).connect();
    expect(onlineManager.online).toBe(false);

    monitor.set('online');
    expect(onlineManager.online).toBe(true);
  });

  it('releases the monitor when TanStack replaces the listener', () => {
    const monitor = new FakeNetwork('online');
    const onlineManager = new FakeOnlineManager();

    new TanStackConnectivityBridge(monitor, onlineManager).connect();
    expect(monitor.isActive()).toBe(true);

    onlineManager.replaceListener();
    expect(monitor.isActive()).toBe(false);
    expect(monitor.deactivations).toBe(1);
  });
});
