import { describe, expect, it, vi } from 'vitest';

import { NavigatorConnectivity } from '../../connectivity/navigator-connectivity';

function createBrowser(onLine: boolean) {
  return { navigator: { onLine }, eventTarget: new EventTarget() };
}

describe('NavigatorConnectivity', () => {
  it('reads navigator.onLine while inactive', () => {
    const browser = createBrowser(true);
    const monitor = new NavigatorConnectivity(browser);

    expect(monitor.getStatus()).toBe('online');

    browser.navigator.onLine = false;

    expect(monitor.getStatus()).toBe('offline');
  });

  it('follows online and offline events only while subscribed', () => {
    const browser = createBrowser(true);
    const monitor = new NavigatorConnectivity(browser);
    const listener = vi.fn();
    const unsubscribe = monitor.subscribe(listener);

    browser.eventTarget.dispatchEvent(new Event('offline'));
    browser.eventTarget.dispatchEvent(new Event('online'));
    unsubscribe();
    browser.eventTarget.dispatchEvent(new Event('offline'));

    expect(listener.mock.calls).toEqual([['offline'], ['online']]);
  });

  it('reports online when no navigator is available', () => {
    const monitor = new NavigatorConnectivity({
      navigator: undefined,
      eventTarget: new EventTarget(),
    });

    expect(monitor.getStatus()).toBe('online');
  });
});
