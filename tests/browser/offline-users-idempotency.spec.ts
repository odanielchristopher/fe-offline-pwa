import { expect, test } from '@playwright/test';

import { signInBeforeLoad } from '../support/technician';

const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001';

/**
 * The server applies the write, but the response never reaches the app.
 * The retry carries the same Idempotency-Key, so the API replays the first
 * result instead of creating the user twice (server/api.ts).
 */
test('a lost response does not create the user twice', async ({
  context,
  page,
  request,
}) => {
  const name = `Usuário idempotente ${Date.now()}`;
  const posts: Array<{ key: string | null; replayed: string | null }> = [];

  await page.route('**/users', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue();
      return;
    }
    const key = await route.request().headerValue('idempotency-key');
    const response = await route.fetch();
    posts.push({
      key,
      replayed: response.headers()['idempotent-replayed'] ?? null,
    });
    if (posts.length === 1) {
      await route.abort('connectionreset');
    } else {
      await route.fulfill({ response });
    }
  });

  try {
    await signInBeforeLoad(page);
    await page.goto('/usuarios');
    await expect(page.getByRole('status')).toContainText('Online');

    await page.getByRole('button', { name: 'Novo usuário' }).click();
    // Offline, the form only offers the companies already read.
    await expect(page.getByLabel('Empresa')).toBeEnabled();
    await context.setOffline(true);
    await expect(page.getByRole('status')).toContainText('Offline');
    await page.getByLabel('Nome').fill(name);
    await page.getByLabel('E-mail').fill('idempotente@example.com');
    await page.getByLabel('Empresa').selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Salvar usuário' }).click();
    await expect(
      page.getByText('Alteração guardada neste dispositivo.'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByRole('status')).toContainText('1 pendente');

    await context.setOffline(false);
    const sync = page.getByRole('button', { name: 'Sincronizar' });
    await sync.click();

    // The first answer was lost: the command waits for its backoff and the
    // manual sync sends it again.
    await expect
      .poll(
        async () => {
          if (posts.length < 2 && (await sync.isVisible())) {
            await sync.click();
          }
          return posts.length;
        },
        { timeout: 15_000 },
      )
      .toBe(2);
    await expect(page.getByRole('status')).not.toContainText('pendente');

    expect(posts[0].key).toBeTruthy();
    expect(posts.map(({ key }) => key)).toEqual([posts[0].key, posts[0].key]);
    expect(posts.map(({ replayed }) => replayed)).toEqual([null, 'true']);

    const stored = await request.get(`${API_URL}/users`, {
      params: { name },
    });
    expect(await stored.json()).toHaveLength(1);
  } finally {
    const leftovers = (await (
      await request.get(`${API_URL}/users`, { params: { name } })
    ).json()) as Array<{ id: string }>;
    for (const { id } of leftovers) {
      await request.delete(`${API_URL}/users/${id}`);
    }
  }
});
