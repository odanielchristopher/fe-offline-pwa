import { expect, test } from '@playwright/test';

import { signInBeforeLoad } from '../support/technician';

type PersistedOfflineState = {
  mutationCount: number;
  /** Persisted company queries; the technician list is persisted too. */
  companyQueryCount: number;
};

async function readPersistedOfflineState(
  page: import('@playwright/test').Page,
): Promise<PersistedOfflineState> {
  return page.evaluate(
    () =>
      new Promise<PersistedOfflineState>((resolve, reject) => {
        const openRequest = indexedDB.open('sistema-fidelizacao');

        openRequest.onerror = () => reject(openRequest.error);
        openRequest.onsuccess = () => {
          const database = openRequest.result;
          const transaction = database.transaction(
            'tanstack-query',
            'readonly',
          );
          const getRequest = transaction
            .objectStore('tanstack-query')
            .get('offline-cache');

          getRequest.onerror = () => reject(getRequest.error);
          getRequest.onsuccess = () => {
            const persistedClient = getRequest.result as
              | {
                  clientState?: {
                    mutations?: unknown[];
                    queries?: Array<{ queryKey: unknown[] }>;
                  };
                }
              | undefined;

            resolve({
              mutationCount:
                persistedClient?.clientState?.mutations?.length ?? 0,
              companyQueryCount: (
                persistedClient?.clientState?.queries ?? []
              ).filter(({ queryKey }) => queryKey[0] === 'companies').length,
            });
            database.close();
          };
        };
      }),
  );
}

test('queues, restores and discards an offline deletion without replaying it', async ({
  context,
  page,
  request,
}) => {
  const deleteRequests: string[] = [];
  page.on('request', (networkRequest) => {
    if (networkRequest.method() === 'DELETE') {
      deleteRequests.push(networkRequest.url());
    }
  });

  await signInBeforeLoad(page);

  await page.goto('/empresas');
  await page.evaluate(async () => {
    await Promise.all(
      (await navigator.serviceWorker.getRegistrations()).map((registration) =>
        registration.unregister(),
      ),
    );
    await Promise.all((await caches.keys()).map((key) => caches.delete(key)));
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase('sistema-fidelizacao');
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('IndexedDB delete blocked'));
    });
  });
  await page.reload();

  await expect(
    page.getByRole('heading', { name: 'Empresas', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Online');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.getByRole('status')).toContainText('Online');

  const serviceWorkerAndCache = await page.evaluate(async () => ({
    controlled: Boolean(navigator.serviceWorker.controller),
    registrations: (await navigator.serviceWorker.getRegistrations()).length,
    cacheKeys: await caches.keys(),
  }));
  expect(serviceWorkerAndCache.controlled).toBe(true);
  expect(serviceWorkerAndCache.registrations).toBeGreaterThan(0);
  expect(serviceWorkerAndCache.cacheKeys.length).toBeGreaterThan(0);

  const deleteButton = page.getByRole('button', { name: /^Excluir / }).first();
  const deleteLabel = await deleteButton.getAttribute('aria-label');
  const companyName = deleteLabel?.replace(/^Excluir /, '');
  expect(companyName).toBeTruthy();

  await context.setOffline(true);
  await expect(page.getByRole('status')).toContainText('Offline');
  page.once('dialog', (dialog) => dialog.accept());
  await deleteButton.click();

  await expect(page.getByText('Exclusão pendente').first()).toBeVisible();
  await expect(page.getByRole('status')).toContainText('1 pendente');
  await expect(
    page.getByRole('button', {
      name: `Cancelar exclusão de ${companyName}`,
    }),
  ).toBeVisible();
  await expect
    .poll(() => readPersistedOfflineState(page))
    .toMatchObject({ mutationCount: 1, companyQueryCount: 1 });

  await context.setOffline(false);
  await expect(page.getByRole('status')).toContainText('Online');
  await expect(page.getByRole('button', { name: 'Sincronizar' })).toBeVisible();
  await expect(page.getByText('Exclusão pendente').first()).toBeVisible();
  expect(deleteRequests).toEqual([]);

  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Empresas', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Offline');
  await expect(page.getByText('Exclusão pendente').first()).toBeVisible();

  await page
    .getByRole('button', {
      name: `Cancelar exclusão de ${companyName}`,
    })
    .click();

  await expect(page.getByText('Exclusão pendente')).toHaveCount(0);
  await expect
    .poll(() => readPersistedOfflineState(page))
    .toMatchObject({ mutationCount: 0, companyQueryCount: 1 });

  await context.setOffline(false);
  await expect(page.getByRole('status')).toContainText('Online');
  await expect(page.getByRole('button', { name: 'Sincronizar' })).toHaveCount(
    0,
  );
  await page.waitForTimeout(250);
  expect(deleteRequests).toEqual([]);

  const companiesResponse = await request.get(
    'http://127.0.0.1:3001/companies?_page=1&_per_page=8',
  );
  expect(companiesResponse.ok()).toBe(true);
  const companies = (await companiesResponse.json()) as {
    data: Array<{ name: string }>;
  };
  expect(companies.data.some((company) => company.name === companyName)).toBe(
    true,
  );
});
