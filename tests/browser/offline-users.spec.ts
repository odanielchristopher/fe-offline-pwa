import { expect, test } from '@playwright/test';

async function readPersistedMutationCount(
  page: import('@playwright/test').Page,
): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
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
              { clientState?: { mutations?: unknown[] } } | undefined;

            resolve(persistedClient?.clientState?.mutations?.length ?? 0);
            database.close();
          };
        };
      }),
  );
}

test('creates, updates, restores and deletes users through the manual offline queue', async ({
  context,
  page,
}) => {
  const writes: Array<{ method: string; url: string; body: unknown }> = [];

  await page.route('**/users**', async (route) => {
    const request = route.request();
    const method = request.method();

    if (!['POST', 'PATCH', 'DELETE'].includes(method)) {
      await route.continue();
      return;
    }

    writes.push({
      method,
      url: request.url(),
      body: request.postDataJSON() as unknown,
    });

    if (method === 'POST') {
      await route.fulfill({
        contentType: 'application/json',
        json: { id: 'offline-created', ...(request.postDataJSON() as object) },
        status: 201,
      });
      return;
    }

    if (method === 'PATCH') {
      await route.fulfill({
        contentType: 'application/json',
        json: request.postDataJSON(),
        status: 200,
      });
      return;
    }

    await route.fulfill({ status: 200 });
  });

  await page.goto('/usuarios');
  await expect(
    page.getByRole('heading', { name: 'Usuários', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Novo usuário' }),
  ).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();

  const firstEditButton = page
    .getByRole('button', { name: /^Editar / })
    .first();
  const secondDeleteButton = page
    .getByRole('button', { name: /^Excluir / })
    .nth(1);
  const editedUserName = (
    await firstEditButton.getAttribute('aria-label')
  )?.replace(/^Editar /, '');
  const deletedUserName = (
    await secondDeleteButton.getAttribute('aria-label')
  )?.replace(/^Excluir /, '');

  expect(editedUserName).toBeTruthy();
  expect(deletedUserName).toBeTruthy();

  await context.setOffline(true);
  await expect(page.getByRole('status')).toContainText('Offline');

  await page.getByRole('button', { name: 'Novo usuário' }).click();
  await page.getByLabel('Nome').fill('Usuário Offline');
  await page.getByLabel('E-mail').fill('offline@example.com');
  await page.getByLabel('Empresa').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Salvar usuário' }).click();
  await expect(
    page.getByText('Alteração guardada neste dispositivo.'),
  ).toBeVisible();
  await expect(page.getByRole('status')).toContainText('1 pendente');
  await page.getByRole('button', { name: 'Cancelar' }).click();

  await firstEditButton.click();
  await page.getByLabel('Nome').fill(`${editedUserName} Offline`);
  await page.getByRole('button', { name: 'Salvar usuário' }).click();
  await expect(
    page.getByText('Alteração guardada neste dispositivo.'),
  ).toBeVisible();
  await expect(page.getByRole('status')).toContainText('2 pendentes');
  await page.getByRole('button', { name: 'Cancelar' }).click();

  page.once('dialog', (dialog) => dialog.accept());
  await secondDeleteButton.click();
  await expect(page.getByText('Exclusão pendente')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('3 pendentes');
  await expect.poll(() => readPersistedMutationCount(page)).toBe(3);
  expect(writes).toEqual([]);

  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Usuários', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Offline');
  await expect(page.getByRole('status')).toContainText('3 pendentes');
  await expect(page.getByText('Exclusão pendente')).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByRole('button', { name: 'Sincronizar' })).toBeVisible();
  await page.getByRole('button', { name: 'Sincronizar' }).click();

  await expect(page.getByRole('status')).not.toContainText('pendente');
  await expect.poll(() => writes.length).toBe(3);
  expect(writes.map(({ method }) => method).sort()).toEqual([
    'DELETE',
    'PATCH',
    'POST',
  ]);
  expect(writes.find(({ method }) => method === 'POST')?.body).toMatchObject({
    name: 'Usuário Offline',
    email: 'offline@example.com',
  });
  expect(writes.find(({ method }) => method === 'PATCH')?.body).toMatchObject({
    name: `${editedUserName} Offline`,
  });
  expect(writes.find(({ method }) => method === 'DELETE')?.url).toContain(
    '/users/',
  );
  await expect.poll(() => readPersistedMutationCount(page)).toBe(0);
});
