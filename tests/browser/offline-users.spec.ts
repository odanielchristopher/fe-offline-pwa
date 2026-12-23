import { expect, test } from '@playwright/test';

import { COMMAND_COLLECTION, signInBeforeLoad } from '../support/technician';

async function readLegacySnapshot(
  page: import('@playwright/test').Page,
): Promise<{ mutations: unknown[]; queryRoots: unknown[] }> {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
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
              mutations: persistedClient?.clientState?.mutations ?? [],
              queryRoots: (persistedClient?.clientState?.queries ?? []).map(
                ({ queryKey }) => queryKey[0],
              ),
            });
            database.close();
          };
        };
      }),
  );
}

async function readPersistedCommandTypes(
  page: import('@playwright/test').Page,
): Promise<string[]> {
  return page.evaluate(async (collection) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('sistema-fidelizacao-commands');

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    try {
      const records = await new Promise<string[]>((resolve, reject) => {
        const request = database
          .transaction('records')
          .objectStore('records')
          .getAll(IDBKeyRange.bound([collection], [collection, []]));

        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
      });
      return records
        .map(
          (record) => JSON.parse(record) as { type: string; sequence: number },
        )
        .sort((left, right) => left.sequence - right.sequence)
        .map(({ type }) => type);
    } finally {
      database.close();
    }
  }, COMMAND_COLLECTION);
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

  await signInBeforeLoad(page);
  await page.goto('/usuarios');
  await expect(
    page.getByRole('button', { name: /^Offline Query/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Usuários', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Novo usuário' }),
  ).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(async () => (await readLegacySnapshot(page)).queryRoots)
    .toEqual(expect.arrayContaining(['users', 'companies']));
  await page.reload();
  await expect(page.getByRole('status')).toContainText('Online');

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
  await page
    .getByRole('button', { name: `Cancelar exclusão de ${deletedUserName}` })
    .click();
  await expect(page.getByText('Exclusão pendente')).toHaveCount(0);
  await expect
    .poll(() => readPersistedCommandTypes(page))
    .toEqual(['users.create', 'users.update']);

  page.once('dialog', (dialog) => dialog.accept());
  await secondDeleteButton.click();
  await expect(page.getByRole('status')).toContainText('3 pendentes');
  await expect
    .poll(() => readPersistedCommandTypes(page))
    .toEqual(['users.create', 'users.update', 'users.delete']);
  expect((await readLegacySnapshot(page)).mutations).toEqual([]);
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
  expect(writes).toEqual([]);
  await page.getByRole('button', { name: 'Sincronizar' }).click();

  await expect(page.getByRole('status')).not.toContainText('pendente');
  await expect.poll(() => writes.length).toBe(3);
  expect(writes.map(({ method }) => method)).toEqual([
    'POST',
    'PATCH',
    'DELETE',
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
  await expect.poll(() => readPersistedCommandTypes(page)).toEqual([]);
  expect((await readLegacySnapshot(page)).mutations).toEqual([]);
});

test('isolates a conflict to one user and unblocks that lane from the failure list', async ({
  context,
  page,
}) => {
  const writes: string[] = [];
  let patchStatus = 409;
  await page.route('**/users**', async (route) => {
    const method = route.request().method();
    if (method === 'PATCH') {
      writes.push(method);
      await route.fulfill({
        status: patchStatus,
        json: { message: 'Rejected' },
      });
    } else if (method === 'DELETE') {
      writes.push(method);
      await route.fulfill({ status: 204 });
    } else {
      await route.continue();
    }
  });

  await signInBeforeLoad(page);
  await page.goto('/usuarios');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(async () => (await readLegacySnapshot(page)).queryRoots)
    .toEqual(expect.arrayContaining(['users', 'companies']));
  await page.reload();
  await expect(page.getByRole('status')).toContainText('Online');
  const editA = page.getByRole('button', { name: /^Editar / }).first();
  const deleteA = page.getByRole('button', { name: /^Excluir / }).first();
  const nameB = await page
    .getByRole('button', { name: /^Excluir / })
    .nth(1)
    .getAttribute('aria-label');

  await context.setOffline(true);
  await expect(page.getByRole('status')).toContainText('Offline');
  await editA.click();
  await page.getByLabel('Nome').fill('Usuário com conflito');
  await page.getByRole('button', { name: 'Salvar usuário' }).click();
  await expect(
    page.getByText('Alteração guardada neste dispositivo.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await deleteA.click();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: nameB!, exact: true }).click();
  await expect
    .poll(() => readPersistedCommandTypes(page))
    .toEqual(['users.update', 'users.delete', 'users.delete']);

  await context.setOffline(false);
  await page.getByRole('button', { name: 'Sincronizar' }).click();
  const failures = page.getByRole('region', {
    name: 'Falhas de sincronização de usuários',
  });
  await expect(
    failures.getByText(
      'A alteração entrou em conflito com o estado no servidor.',
    ),
  ).toBeVisible();
  await expect.poll(() => writes).toEqual(['PATCH', 'DELETE']);
  await expect
    .poll(() => readPersistedCommandTypes(page))
    .toEqual(['users.update', 'users.delete']);
  await expect(page.getByRole('button', { name: 'Sincronizar' })).toBeHidden();

  await failures.getByRole('button', { name: 'Descartar' }).click();
  await expect(failures).toBeHidden();
  await page.getByRole('button', { name: 'Sincronizar' }).click();
  await expect.poll(() => writes).toEqual(['PATCH', 'DELETE', 'DELETE']);
  await expect.poll(() => readPersistedCommandTypes(page)).toEqual([]);

  patchStatus = 422;
  await editA.click();
  await page.getByLabel('Nome').fill('Usuário com dados rejeitados');
  const save = page.getByRole('button', { name: 'Salvar usuário' });
  await save.click();
  await expect(
    page.getByText('Não foi possível salvar o usuário. Tente novamente.'),
  ).toBeVisible();
  await expect(save).toBeEnabled();
  await expect(failures).toBeHidden();
  await expect.poll(() => readPersistedCommandTypes(page)).toEqual([]);
});
