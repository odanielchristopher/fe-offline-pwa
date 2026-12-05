import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HealthCheckConnectivity } from '../../connectivity/health-check-connectivity';

import { FakeNetwork } from './fake-network';

const HEALTH_URL = 'https://api.example.test/health';

function respond(status: number) {
  return vi.fn(async () => new Response(null, { status }));
}

describe('HealthCheckConnectivity', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports offline without a request while the network is offline', async () => {
    const fetch = respond(200);
    const monitor = new HealthCheckConnectivity({
      url: HEALTH_URL,
      network: new FakeNetwork('offline'),
      fetch,
    });

    await expect(monitor.check()).resolves.toBe('offline');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('is online only when the endpoint answers with a healthy response', async () => {
    const fetch = respond(200);
    const monitor = new HealthCheckConnectivity({
      url: HEALTH_URL,
      network: new FakeNetwork('online'),
      fetch,
    });

    await expect(monitor.check()).resolves.toBe('online');

    fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));

    await expect(monitor.check()).resolves.toBe('offline');
    expect(fetch).toHaveBeenCalledWith(
      HEALTH_URL,
      expect.objectContaining({ cache: 'no-store' }),
    );
  });

  it('uses a custom health rule', async () => {
    const monitor = new HealthCheckConnectivity({
      url: HEALTH_URL,
      network: new FakeNetwork('online'),
      fetch: respond(503),
      isHealthy: (response) => response.status < 600,
    });

    await expect(monitor.check()).resolves.toBe('online');
  });

  it('treats request failures and timeouts as offline', async () => {
    const network = new FakeNetwork('online');
    const failing = new HealthCheckConnectivity({
      url: HEALTH_URL,
      network,
      fetch: vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    });

    await expect(failing.check()).resolves.toBe('offline');

    const hanging = new HealthCheckConnectivity({
      url: HEALTH_URL,
      network,
      timeout: 1_000,
      fetch: (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    });
    const result = hanging.check();

    await vi.advanceTimersByTimeAsync(1_000);

    await expect(result).resolves.toBe('offline');
  });

  it('checks on activation and on every interval only while subscribed', async () => {
    const fetch = respond(200);
    const monitor = new HealthCheckConnectivity({
      url: HEALTH_URL,
      interval: 10_000,
      network: new FakeNetwork('online'),
      fetch,
    });
    const unsubscribe = monitor.subscribe(vi.fn());

    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch).toHaveBeenCalledTimes(2);

    unsubscribe();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('follows the network: offline at once, checked again when it returns', async () => {
    const network = new FakeNetwork('online');
    const fetch = respond(200);
    const monitor = new HealthCheckConnectivity({
      url: HEALTH_URL,
      network,
      fetch,
    });
    const listener = vi.fn();

    monitor.subscribe(listener);
    await vi.advanceTimersByTimeAsync(0);

    network.set('offline');
    expect(monitor.getStatus()).toBe('offline');

    network.set('online');
    await vi.advanceTimersByTimeAsync(0);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(listener.mock.calls).toEqual([['offline'], ['online']]);
  });

  it('ignores a healthy answer that arrives after the network dropped', async () => {
    const network = new FakeNetwork('online');
    let answer: (response: Response) => void = () => undefined;
    const monitor = new HealthCheckConnectivity({
      url: HEALTH_URL,
      network,
      fetch: () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    });
    const result = monitor.check();

    network.set('offline');
    answer(new Response(null, { status: 200 }));

    await expect(result).resolves.toBe('offline');
    expect(monitor.getStatus()).toBe('offline');
  });

  it('keeps checking when a listener throws', async () => {
    vi.stubGlobal('queueMicrotask', vi.fn());

    const fetch = respond(200);
    const monitor = new HealthCheckConnectivity({
      url: HEALTH_URL,
      interval: 10_000,
      network: new FakeNetwork('online'),
      fetch,
    });

    fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
    monitor.subscribe(() => {
      throw new Error('listener failed');
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(monitor.getStatus()).toBe('offline');

    await vi.advanceTimersByTimeAsync(10_000);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(monitor.getStatus()).toBe('online');

    vi.unstubAllGlobals();
  });

  it('shares one request between concurrent checks', async () => {
    const fetch = respond(200);
    const monitor = new HealthCheckConnectivity({
      url: HEALTH_URL,
      network: new FakeNetwork('online'),
      fetch,
    });

    await Promise.all([monitor.check(), monitor.check(), monitor.check()]);

    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
