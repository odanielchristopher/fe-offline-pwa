import { expect, test, type Route } from '@playwright/test';

import { signInBeforeLoad } from '../support/technician';

const API_PATTERN = 'http://localhost:3001/**';

/** Lists the first segment of every query key in the persisted snapshot. */
async function readPersistedQueryRoots(
  page: import('@playwright/test').Page,
): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const openRequest = indexedDB.open('sistema-fidelizacao');

        openRequest.onerror = () => reject(openRequest.error);
        openRequest.onsuccess = () => {
          const database = openRequest.result;
          const getRequest = database
            .transaction('tanstack-query', 'readonly')
            .objectStore('tanstack-query')
            .get('offline-cache');

          getRequest.onerror = () => reject(getRequest.error);
          getRequest.onsuccess = () => {
            const persisted = getRequest.result as
              | { clientState?: { queries?: Array<{ queryKey: unknown[] }> } }
              | undefined;

            resolve(
              (persisted?.clientState?.queries ?? []).map((query) =>
                String(query.queryKey[0]),
              ),
            );
            database.close();
          };
        };
      }),
  );
}

test('treats an unreachable API as offline while the browser network is up', async ({
  context,
  page,
}) => {
  const writes: Array<{ method: string; body: unknown }> = [];

  // Fulfil user writes so the scenario never changes database.json.
  await page.route('**/users**', async (route) => {
    const request = route.request();

    if (request.method() !== 'POST') {
      await route.continue();
      return;
    }

    writes.push({
      method: request.method(),
      body: request.postDataJSON() as unknown,
    });
    await route.fulfill({
      contentType: 'application/json',
      json: { id: 'api-recovered', ...(request.postDataJSON() as object) },
      status: 201,
    });
  });

  await signInBeforeLoad(page);

  await page.goto('/usuarios');
  await expect(
    page.getByRole('heading', { name: 'Usuários', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Novo usuário' }),
  ).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.getByRole('status')).toContainText('Online');
  // The persister writes with a throttle: wait until the data the form needs
  // offline (users and companies) is in IndexedDB before the API goes away.
  await expect
    .poll(() => readPersistedQueryRoots(page))
    .toEqual(expect.arrayContaining(['users', 'companies']));

  // The API stops answering, but the browser keeps its network.
  const refuseConnection = (route: Route) => route.abort('connectionrefused');

  await page.route(API_PATTERN, refuseConnection);
  await page.reload();

  await expect(page.getByRole('status')).toContainText('Offline');
  expect(await page.evaluate(() => navigator.onLine)).toBe(true);

  // A write is queued instead of failing against the unreachable API.
  await page.getByRole('button', { name: 'Novo usuário' }).click();
  await page.getByLabel('Nome').fill('Usuário API Fora');
  await page.getByLabel('E-mail').fill('api-fora@example.com');
  await page.getByLabel('Empresa').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Salvar usuário' }).click();
  await expect(
    page.getByText('Alteração guardada neste dispositivo.'),
  ).toBeVisible();
  await expect(page.getByRole('status')).toContainText('1 pendente');
  await page.getByRole('button', { name: 'Cancelar' }).click();
  expect(writes).toEqual([]);

  // The API comes back; a network change triggers an immediate health check.
  await page.unroute(API_PATTERN, refuseConnection);
  await context.setOffline(true);
  await context.setOffline(false);

  await expect(page.getByRole('status')).toContainText('Online');
  await page.getByRole('button', { name: 'Sincronizar' }).click();

  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({
    method: 'POST',
    body: { name: 'Usuário API Fora', email: 'api-fora@example.com' },
  });
  await expect(page.getByRole('status')).not.toContainText('pendente');
});
