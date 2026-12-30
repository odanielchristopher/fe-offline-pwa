import { expect, test } from '@playwright/test';

import { signInBeforeLoad } from '../support/technician';

test('inspects queued and persisted commands while legacy writes remain online', async ({
  page,
}) => {
  const writes: string[] = [];
  let failUpdate = true;
  let legacyWrites = 0;
  await page.route('**/companies/**', async (route) => {
    if (new URL(route.request().url()).searchParams.has('_embed')) {
      await route.fulfill({ json: { users: [] } });
    } else if (route.request().method() === 'DELETE') {
      legacyWrites++;
      await route.fulfill({ status: 204 });
    } else {
      await route.continue();
    }
  });
  await page.route('**/users**', async (route) => {
    const method = route.request().method();
    if (method === 'PATCH') {
      writes.push(method);
      await route.fulfill({
        status: failUpdate ? 409 : 200,
        json: failUpdate
          ? { message: 'Rejected' }
          : { id: 'user', ...route.request().postDataJSON() },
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
  await expect(page.getByRole('status')).toContainText('Online');
  const trigger = page.getByRole('button', { name: /^Offline Query DevTools/ });
  await trigger.click();
  const panel = page.getByRole('dialog', { name: 'Offline Query DevTools' });
  await panel.getByRole('switch', { name: 'Pausar envios' }).click();
  await expect(
    panel.getByRole('status', { name: 'Estado do motor' }),
  ).toContainText('Online');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAccessibleName(/envios pausados$/);

  await page.getByRole('link', { name: 'Empresas' }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await page
    .getByRole('button', { name: /^Excluir / })
    .first()
    .click();
  await expect.poll(() => legacyWrites).toBe(1);
  await page.getByRole('link', { name: 'Usuários' }).click();

  const edit = page.getByRole('button', { name: /^Editar / }).first();
  await edit.click();
  await page.getByLabel('Nome').fill('Valor para inspecionar');
  await page.getByRole('button', { name: 'Salvar usuário' }).click();
  await expect(
    page.getByText('Alteração guardada neste dispositivo.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  expect(writes).toEqual([]);

  await trigger.click();
  const lane = panel.getByRole('article', { name: /^Faixa / });
  await expect(lane).toHaveCount(1);
  await expect(lane).toContainText('Pausada');
  await lane.getByRole('button', { name: /users.update/ }).click();
  const detail = panel.getByRole('region', { name: 'Detalhes do comando' });
  await expect(detail).toContainText('Envios pausados');
  await expect(detail.getByText(/Valor para inspecionar/)).toBeVisible();
  await expect(detail.getByText(/^user · /)).toBeVisible();

  await panel.getByRole('tab', { name: /Armazenamento/ }).click();
  await expect(
    panel.getByRole('status', { name: 'Comparação com a fila' }),
  ).toContainText('1 registro lido');
  await expect(panel.getByText(/Valor para inspecionar/)).toHaveCount(0);

  await panel.getByRole('button', { name: 'Retomar envios' }).click();
  await panel.getByRole('button', { name: 'Fechar' }).click();
  await page.getByRole('button', { name: 'Sincronizar' }).click();
  await expect.poll(() => writes).toEqual(['PATCH']);

  await trigger.click();
  await expect(trigger).toHaveAccessibleName(/1 com falha/);
  await panel.getByRole('tab', { name: /Avisos/ }).click();
  await expect(panel.getByText('Nenhum aviso ativo')).toBeVisible();
  await panel.getByRole('tab', { name: /Fila/ }).click();
  await panel.getByRole('button', { name: 'Comandos' }).click();
  await panel.getByRole('button', { name: /^Falhas/ }).click();
  await panel
    .getByRole('list', { name: 'Comandos' })
    .getByRole('button', { name: /users.update/ })
    .click();
  await expect(detail).toContainText('conflict');
  failUpdate = false;
  await panel.getByRole('button', { name: 'Reenviar' }).click();
  await expect.poll(() => writes).toEqual(['PATCH', 'PATCH']);
  await panel.getByRole('tab', { name: /Histórico/ }).click();
  const events = panel.getByRole('list', { name: 'Histórico' });
  await expect(
    events.getByRole('listitem').filter({ hasText: /Reaberto.*users\.update/ }),
  ).toHaveCount(1);
  await expect(
    events
      .getByRole('listitem')
      .filter({ hasText: /Concluído.*users\.update/ }),
  ).toHaveCount(1);
  await expect(panel.getByText(/Valor para inspecionar/)).toHaveCount(0);

  await panel.getByRole('switch', { name: 'Pausar envios' }).click();
  await panel.getByRole('button', { name: 'Fechar' }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await page
    .getByRole('button', { name: /^Excluir / })
    .first()
    .click();
  await expect(page.getByText('Exclusão pendente')).toBeVisible();
  await trigger.click();
  await panel.getByRole('tab', { name: /Fila/ }).click();
  await panel
    .getByRole('button', { name: /users.delete/ })
    .first()
    .click();
  await panel.getByRole('button', { name: 'Descartar', exact: true }).click();
  await panel.getByRole('button', { name: 'Confirmar descarte' }).click();
  await panel.getByRole('tab', { name: /Histórico/ }).click();
  await expect(
    events
      .getByRole('listitem')
      .filter({ hasText: /Descartado.*users\.delete/ }),
  ).toHaveCount(1);
  expect(writes).toEqual(['PATCH', 'PATCH']);

  await page.reload();
  await expect(trigger).toHaveAccessibleName(
    'Offline Query DevTools: 0 comandos na fila',
  );
});

test('opens the detail over the list on a phone and returns with Voltar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signInBeforeLoad(page);
  await page.goto('/usuarios');
  await expect(page.getByRole('status')).toContainText('Online');
  const trigger = page.getByRole('button', { name: /^Offline Query DevTools/ });
  await trigger.click();
  const panel = page.getByRole('dialog', { name: 'Offline Query DevTools' });
  await expect(panel).toHaveJSProperty('offsetWidth', 390);
  await panel.getByRole('switch', { name: 'Pausar envios' }).click();
  await panel.getByRole('button', { name: 'Fechar' }).click();

  await page
    .getByRole('button', { name: /^Editar / })
    .first()
    .click();
  await page.getByLabel('Nome').fill('Tela pequena');
  await page.getByRole('button', { name: 'Salvar usuário' }).click();
  await expect(
    page.getByText('Alteração guardada neste dispositivo.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();

  await trigger.click();
  const detail = panel.getByRole('region', { name: 'Detalhes do comando' });
  await expect(detail).toBeHidden();
  await panel
    .getByRole('article', { name: /^Faixa / })
    .getByRole('button', { name: /users.update/ })
    .click();
  await expect(detail).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Faixas' })).toBeHidden();
  const discard = panel.getByRole('button', { name: 'Descartar', exact: true });
  expect((await discard.boundingBox())?.height).toBeGreaterThanOrEqual(36);

  await panel.getByRole('button', { name: 'Voltar' }).click();
  await expect(detail).toBeHidden();
  await expect(panel.getByRole('button', { name: 'Faixas' })).toBeVisible();

  await panel
    .getByRole('button', { name: /users.update/ })
    .first()
    .click();
  await discard.click();
  const confirm = panel.getByRole('button', { name: 'Confirmar descarte' });
  await expect(confirm).toBeInViewport();
  await confirm.click();
  await panel.getByRole('button', { name: 'Retomar envios' }).click();
  await expect(trigger).toHaveAccessibleName(
    'Offline Query DevTools: 0 comandos na fila',
  );
});
