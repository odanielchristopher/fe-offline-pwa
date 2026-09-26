import { expect, test } from '@playwright/test';

type LoadScenario = {
  name: string;
  mutations: number;
  queries: number;
};

type LoadResult = LoadScenario & {
  bytes: number;
  initialWriteMs: number;
  readMs: number;
  tenOverwritesMs: number;
  recordCount: number;
};

const scenarios: LoadScenario[] = [
  { name: 'small', mutations: 25, queries: 100 },
  { name: 'medium', mutations: 250, queries: 1_000 },
  { name: 'large', mutations: 1_000, queries: 5_000 },
];

test('measures whole-snapshot IndexedDB amplification under queued mutation load', async ({
  page,
}) => {
  await page.goto('/');

  const results = await page.evaluate(async (loadScenarios) => {
    const databaseName = 'offline-snapshot-load-test';
    const storeName = 'tanstack-query';
    const key = 'offline-cache';

    const deleteDatabase = () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.deleteDatabase(databaseName);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
        request.onblocked = () =>
          reject(new Error('IndexedDB load-test cleanup was blocked.'));
      });

    const openDatabase = () =>
      new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(databaseName, 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore(storeName);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });

    const runRequest = <T>(
      database: IDBDatabase,
      mode: IDBTransactionMode,
      operation: (store: IDBObjectStore) => IDBRequest<T>,
    ) =>
      new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(storeName, mode);
        const request = operation(transaction.objectStore(storeName));
        let result: T;

        request.onsuccess = () => {
          result = request.result;
        };
        request.onerror = () => reject(request.error);
        transaction.oncomplete = () => resolve(result);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });

    const countRecords = (database: IDBDatabase) =>
      runRequest(database, 'readonly', (store) => store.count());

    const putSnapshot = (database: IDBDatabase, snapshot: unknown) =>
      runRequest(database, 'readwrite', (store) => store.put(snapshot, key));

    const readSnapshot = (database: IDBDatabase) =>
      runRequest(database, 'readonly', (store) => store.get(key));

    const createSnapshot = ({ mutations, queries }: LoadScenario) => ({
      timestamp: Date.now(),
      buster: 'load-test',
      clientState: {
        queries: Array.from({ length: queries }, (_, index) => ({
          dehydratedAt: Date.now(),
          queryHash: `["entity",${index}]`,
          queryKey: ['entity', index],
          meta: { offline: { persist: true } },
          state: {
            data: {
              id: index,
              name: `Entity ${index}`,
              payload: 'q'.repeat(1_024),
            },
            dataUpdatedAt: Date.now(),
            error: null,
            errorUpdatedAt: 0,
            fetchFailureCount: 0,
            fetchFailureReason: null,
            fetchMeta: null,
            isInvalidated: false,
            status: 'success',
            fetchStatus: 'idle',
          },
        })),
        mutations: Array.from({ length: mutations }, (_, index) => ({
          mutationKey: ['entity', 'update'],
          meta: {
            offline: { discardable: true, enabled: true },
          },
          state: {
            context: undefined,
            data: undefined,
            error: null,
            failureCount: 0,
            failureReason: null,
            isPaused: true,
            status: 'pending',
            variables: {
              id: index,
              payload: 'm'.repeat(512),
            },
            submittedAt: Date.now() + index,
          },
        })),
      },
    });

    await deleteDatabase();
    const database = await openDatabase();
    const loadResults: LoadResult[] = [];

    try {
      for (const scenario of loadScenarios) {
        const snapshot = createSnapshot(scenario);
        const bytes = new TextEncoder().encode(
          JSON.stringify(snapshot),
        ).byteLength;

        const initialWriteStartedAt = performance.now();
        await putSnapshot(database, snapshot);
        const initialWriteMs = performance.now() - initialWriteStartedAt;

        const readStartedAt = performance.now();
        const restored = (await readSnapshot(database)) as typeof snapshot;
        const readMs = performance.now() - readStartedAt;

        const overwritesStartedAt = performance.now();
        for (let write = 0; write < 10; write += 1) {
          snapshot.timestamp = Date.now();
          snapshot.clientState.mutations[0]!.state.variables.payload = `write-${write}-${'m'.repeat(504)}`;
          await putSnapshot(database, snapshot);
        }
        const tenOverwritesMs = performance.now() - overwritesStartedAt;

        loadResults.push({
          ...scenario,
          bytes,
          initialWriteMs,
          readMs,
          tenOverwritesMs,
          recordCount: await countRecords(database),
        });

        if (
          restored.clientState.queries.length !== scenario.queries ||
          restored.clientState.mutations.length !== scenario.mutations
        ) {
          throw new Error(
            `Snapshot integrity check failed for ${scenario.name}.`,
          );
        }
      }
    } finally {
      database.close();
      await deleteDatabase();
    }

    return loadResults;
  }, scenarios);

  // This report is the benchmark's intended output.
  // eslint-disable-next-line no-console
  console.table(
    results.map((result) => ({
      scenario: result.name,
      queries: result.queries,
      mutations: result.mutations,
      megabytes: (result.bytes / 1024 / 1024).toFixed(2),
      initialWriteMs: result.initialWriteMs.toFixed(2),
      readMs: result.readMs.toFixed(2),
      tenOverwritesMs: result.tenOverwritesMs.toFixed(2),
      averageOverwriteMs: (result.tenOverwritesMs / 10).toFixed(2),
      records: result.recordCount,
    })),
  );

  expect(results).toHaveLength(scenarios.length);
  results.forEach((result) => {
    expect(result.recordCount).toBe(1);
    expect(result.bytes).toBeGreaterThan(0);
  });
});
