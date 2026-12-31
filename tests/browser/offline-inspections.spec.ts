import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';

const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001';

type ServerInspection = {
  id: string;
  uid: string;
  status: string;
  answers: Record<string, { result: string; note: string }>;
};

async function readPersistedQueryRoots(page: Page): Promise<unknown[]> {
  return page.evaluate(
    () =>
      new Promise<unknown[]>((resolve, reject) => {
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
              (persisted?.clientState?.queries ?? []).map(
                ({ queryKey }) => queryKey[0],
              ),
            );
            database.close();
          };
        };
      }),
  );
}

/** Signs in through the screen, while online, and keeps the data for offline use. */
async function signInAndPrepareOffline(page: Page, name: string) {
  await page.goto('/vistorias');
  await expect(
    page.getByRole('heading', { name: 'Quem está usando o aparelho?' }),
  ).toBeVisible();
  await page.getByRole('button', { name: `Entrar como ${name}` }).click();
  await expect(
    page.getByRole('heading', { name: 'Vistorias', exact: true }),
  ).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() => readPersistedQueryRoots(page))
    .toEqual(
      expect.arrayContaining(['technicians', 'sites', 'checklist-items']),
    );
  await page.reload();
  await expect(page.getByRole('status')).toContainText('Online');
}

async function switchTechnician(page: Page, from: string, to: string) {
  await page
    .getByRole('button', { name: `Técnico: ${from}. Trocar técnico` })
    .click();
  await page.getByRole('button', { name: `Entrar como ${to}` }).click();
}

async function startInspection(page: Page, site: string) {
  await page.getByRole('button', { name: 'Nova vistoria' }).click();
  await page.getByRole('button', { name: new RegExp(site) }).click();
  await expect(page.getByRole('heading', { name: site })).toBeVisible();
}

async function deleteInspections(
  request: APIRequestContext,
  technicianId: string,
  since: string,
) {
  const response = await request.get(`${API_URL}/inspections`, {
    params: { technicianId },
  });
  const inspections = (await response.json()) as Array<
    ServerInspection & { startedAt: string }
  >;
  for (const { id, startedAt } of inspections) {
    if (startedAt >= since) {
      await request.delete(`${API_URL}/inspections/${id}`);
    }
  }
}

test('fills an inspection offline, keeps it across a technician change and sends it', async ({
  context,
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const since = new Date().toISOString();
  try {
    await signInAndPrepareOffline(page, 'Carla Mendes');

    await context.setOffline(true);
    await expect(page.getByRole('status')).toContainText('Offline');
    await startInspection(page, 'Escola Municipal Rio Branco');

    const items = page.getByRole('group');
    await expect(items).toHaveCount(5);
    for (let index = 0; index < 5; index += 1) {
      const result = index === 1 ? 'Não conforme' : 'Conforme';
      await items
        .nth(index)
        .getByRole('button', { name: result, exact: true })
        .click();
    }
    const note = page.getByLabel(
      'Observação sobre Saídas de emergência desobstruídas',
    );
    await note.fill('Porta lateral travada');
    await note.blur();
    // The note joins the answer still in the queue: 1 creation, 5 answers and
    // 1 completion.
    await page.getByRole('button', { name: 'Concluir vistoria' }).click();
    await expect(page.getByText('Concluída', { exact: true })).toBeVisible();
    await expect(page.getByText('7 alterações a enviar')).toBeVisible();

    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Escola Municipal Rio Branco' }),
    ).toBeVisible();
    await expect(page.getByText('5 de 5 itens respondidos')).toBeVisible();
    await expect(note).toHaveValue('Porta lateral travada');

    await switchTechnician(page, 'Carla Mendes', 'Rafael Souza');
    const dialog = page.getByRole('dialog', {
      name: 'Alterações de Carla Mendes',
    });
    await expect(dialog).toContainText('7 alterações');
    await dialog.getByRole('button', { name: 'Guardar para depois' }).click();
    await expect(
      page.getByRole('button', {
        name: 'Técnico: Rafael Souza. Trocar técnico',
      }),
    ).toBeVisible();
    await expect(page.getByText('Vistoria não encontrada')).toBeVisible();
    await page.getByRole('link', { name: 'Vistorias' }).first().click();
    await expect(page.getByText('Nenhuma vistoria ainda.')).toBeVisible();

    await switchTechnician(page, 'Rafael Souza', 'Carla Mendes');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('7 alterações a enviar')).toBeVisible();
    await expect(page.getByRole('status')).toContainText('7 pendentes');

    await context.setOffline(false);
    await page.getByRole('button', { name: 'Sincronizar' }).click();
    // Each write waits for the previous one of the same inspection.
    await expect(page.getByText('Concluída', { exact: true })).toBeVisible();
    await expect(page.getByText(/ a enviar$/)).toHaveCount(0, {
      timeout: 45_000,
    });

    const response = await request.get(`${API_URL}/inspections`, {
      params: { technicianId: 't1' },
    });
    const sent = (
      (await response.json()) as Array<ServerInspection & { startedAt: string }>
    ).filter(({ startedAt }) => startedAt >= since);
    expect(sent).toHaveLength(1);
    expect(sent[0].status).toBe('completed');
    expect(Object.keys(sent[0].answers)).toHaveLength(5);
    expect(sent[0].answers['2']).toEqual({
      result: 'non-conforming',
      note: 'Porta lateral travada',
    });
    await expect(page.getByRole('status')).not.toContainText('pendente');
  } finally {
    await deleteInspections(request, 't1', since);
  }
});

test('corrects the site of an inspection before it is sent', async ({
  context,
  page,
  request,
}) => {
  const since = new Date().toISOString();
  const writes: string[] = [];
  page.on('request', (sent) => {
    if (sent.url().includes('/inspections') && sent.method() !== 'GET') {
      writes.push(sent.method());
    }
  });
  try {
    await signInAndPrepareOffline(page, 'Carla Mendes');
    await context.setOffline(true);
    await startInspection(page, 'Escola Municipal Rio Branco');

    const changeSite = page.getByRole('button', { name: 'Trocar local' });
    await changeSite.click();
    await page
      .getByRole('button', { name: /Posto de Saúde Vila Nova/ })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Posto de Saúde Vila Nova' }),
    ).toBeVisible();
    await expect(page.getByText('1 alteração a enviar')).toBeVisible();

    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Posto de Saúde Vila Nova' }),
    ).toBeVisible();

    await context.setOffline(false);
    await page.getByRole('button', { name: 'Sincronizar' }).click();
    await expect(page.getByText(/ a enviar$/)).toHaveCount(0);
    // The server has it now: the module no longer offers the correction.
    await expect(changeSite).toHaveCount(0);

    const response = await request.get(`${API_URL}/inspections`, {
      params: { technicianId: 't1' },
    });
    const sent = (
      (await response.json()) as Array<{ startedAt: string; siteId: string }>
    ).filter(({ startedAt }) => startedAt >= since);
    expect(sent.map(({ siteId }) => siteId)).toEqual(['2']);
    expect(writes).toEqual(['POST']);
  } finally {
    await deleteInspections(request, 't1', since);
  }
});

test('erases the pending inspection when the next technician chooses so', async ({
  context,
  page,
  request,
}) => {
  const since = new Date().toISOString();
  try {
    await signInAndPrepareOffline(page, 'Júlia Andrade');
    await context.setOffline(true);
    await startInspection(page, 'Biblioteca Pública Norte');

    await switchTechnician(page, 'Júlia Andrade', 'Rafael Souza');
    const dialog = page.getByRole('dialog', {
      name: 'Alterações de Júlia Andrade',
    });
    await dialog.getByRole('button', { name: 'Apagar alterações' }).click();
    await expect(
      page.getByRole('button', {
        name: 'Técnico: Rafael Souza. Trocar técnico',
      }),
    ).toBeVisible();

    await switchTechnician(page, 'Rafael Souza', 'Júlia Andrade');
    await page.getByRole('link', { name: 'Vistorias' }).first().click();
    await expect(page.getByText('Nenhuma vistoria ainda.')).toBeVisible();
    await expect(page.getByRole('status')).not.toContainText('pendente');

    await context.setOffline(false);
    const response = await request.get(`${API_URL}/inspections`, {
      params: { technicianId: 't3' },
    });
    expect(
      ((await response.json()) as Array<{ startedAt: string }>).filter(
        ({ startedAt }) => startedAt >= since,
      ),
    ).toEqual([]);
  } finally {
    await deleteInspections(request, 't3', since);
  }
});

async function createSite(page: Page, name: string) {
  await page.getByRole('button', { name: 'Cadastrar local' }).click();
  await page.getByLabel('Nome').fill(name);
  await page.getByLabel('Endereço').fill('Rua Nova, 10 — Fortaleza, CE');
  await page.getByRole('button', { name: 'Salvar local' }).click();
  await expect(
    page.getByRole('button', { name: new RegExp(name) }),
  ).toContainText('Ainda não enviado');
}

async function sentInspections(request: APIRequestContext, since: string) {
  const response = await request.get(`${API_URL}/inspections`, {
    params: { technicianId: 't1' },
  });
  return (
    (await response.json()) as Array<{ startedAt: string; siteId: string }>
  ).filter(({ startedAt }) => startedAt >= since);
}

async function sitesNamed(request: APIRequestContext, name: string) {
  const response = await request.get(`${API_URL}/sites`, { params: { name } });
  return (await response.json()) as Array<{ id: string }>;
}

test('creates a site offline and sends its inspection with the server ID', async ({
  context,
  page,
  request,
}) => {
  const since = new Date().toISOString();
  const name = `Creche ${Date.now()}`;
  try {
    await signInAndPrepareOffline(page, 'Carla Mendes');
    await context.setOffline(true);
    // Started in another site and corrected: the creation now waits for a
    // command that is behind it in the queue.
    await startInspection(page, 'Escola Municipal Rio Branco');
    await page.getByRole('button', { name: 'Trocar local' }).click();
    await createSite(page, name);
    await page.getByRole('button', { name: new RegExp(name) }).click();
    await expect(page.getByRole('heading', { name })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await expect(page.getByRole('status')).toContainText('2 pendentes');

    await context.setOffline(false);
    await page.getByRole('button', { name: 'Sincronizar' }).click();
    await expect(page.getByText(/ a enviar$/)).toHaveCount(0);
    await expect(page.getByRole('heading', { name })).toBeVisible();

    const [site, ...repeated] = await sitesNamed(request, name);
    expect(repeated).toEqual([]);
    const sent = await sentInspections(request, since);
    expect(sent.map(({ siteId }) => siteId)).toEqual([site.id]);
  } finally {
    await deleteInspections(request, 't1', since);
    for (const { id } of await sitesNamed(request, name)) {
      await request.delete(`${API_URL}/sites/${id}`);
    }
  }
});

test('keeps an inspection whose site was refused until another is chosen', async ({
  context,
  page,
  request,
}) => {
  const since = new Date().toISOString();
  const name = `Creche recusada ${Date.now()}`;
  await page.route('**/sites', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({ status: 422, json: { error: 'invalid' } });
    } else {
      await route.continue();
    }
  });
  try {
    await signInAndPrepareOffline(page, 'Carla Mendes');
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Nova vistoria' }).click();
    await createSite(page, name);
    await page.getByRole('button', { name: new RegExp(name) }).click();
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await page.getByRole('link', { name: 'Vistorias' }).first().click();

    await context.setOffline(false);
    await page.getByRole('button', { name: 'Sincronizar' }).click();
    const failures = page.getByRole('region', {
      name: 'Falhas de sincronização de vistorias',
    });
    await expect(failures.getByRole('listitem')).toHaveCount(1);
    await expect(failures).toContainText('Cadastro de local');
    expect(await sentInspections(request, since)).toEqual([]);

    await failures.getByRole('button', { name: 'Descartar' }).click();
    await expect(failures).toContainText('Início de vistoria');
    await expect(failures).toContainText('usa um cadastro que foi descartado');
    await expect(
      failures.getByRole('button', { name: 'Tentar novamente' }),
    ).toHaveCount(0);

    await page.getByRole('link', { name: /Iniciada em/ }).click();
    await page.getByRole('button', { name: 'Trocar local' }).click();
    await page
      .getByRole('button', { name: /Posto de Saúde Vila Nova/ })
      .click();
    await page.getByRole('button', { name: 'Sincronizar' }).click();
    await expect(page.getByText(/ a enviar$/)).toHaveCount(0);
    await expect
      .poll(async () =>
        (await sentInspections(request, since)).map(({ siteId }) => siteId),
      )
      .toEqual(['2']);
  } finally {
    await deleteInspections(request, 't1', since);
  }
});
