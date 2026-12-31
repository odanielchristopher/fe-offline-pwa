// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { OfflineInspector, SyncPause } from '../../../devtools';
import { OfflineDevTools } from '../../../devtools/react';
import { MemoryStorage, OfflineEngine } from '../../../index';
import { FakeNetwork } from '../../connectivity/fake-network';

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});

const disposers: (() => void)[] = [];
afterEach(() => {
  cleanup();
  disposers.splice(0).forEach((dispose) => dispose());
});

async function mount(order: 'fifo' | 'lanes' = 'lanes') {
  const pause = new SyncPause();
  const connectivity = new FakeNetwork('offline');
  const engine = new OfflineEngine({
    storage: new MemoryStorage(),
    connectivity,
    sync: { mode: 'manual', order, pause },
  });
  const inspector = new OfflineInspector(engine, { pause });
  inspector.start();
  disposers.push(
    () => inspector.dispose(),
    () => engine.dispose(),
  );
  engine.define({
    type: 'save',
    lane: (value: { lane: string }) => value.lane,
    execute: () => undefined,
  });
  await engine.restore();
  render(
    <OfflineDevTools inspector={inspector} position="top-left" offset={8} />,
  );
  return { engine, inspector, connectivity };
}

async function enqueue(engine: OfflineEngine, lanes: string[]) {
  await act(async () => {
    for (const lane of lanes) await engine.enqueue('save', { lane });
  });
}

function open() {
  fireEvent.click(
    screen.getByRole('button', { name: /^Offline Query DevTools/ }),
  );
  return screen.getByRole('dialog');
}

describe('OfflineDevTools', () => {
  it('places the trigger and shows the empty queue', async () => {
    await mount();
    const trigger = screen.getByRole('button', {
      name: 'Offline Query DevTools: 0 comandos na fila',
    });
    expect(trigger.style.top).toBe('8px');
    expect(trigger.style.left).toBe('8px');
    const panel = open();
    expect(within(panel).getByText('Fila vazia')).toBeTruthy();
    expect(within(panel).getByText('Nenhum comando selecionado')).toBeTruthy();
  });

  it('shows a long lane as a trail and opens it filtered in the list', async () => {
    const { engine } = await mount();
    await enqueue(engine, ['a', 'a', 'a', 'a', 'a', 'a', 'b']);
    const panel = open();
    const lane = within(panel).getByRole('article', { name: 'Faixa a' });
    const trail = within(lane).getByRole('list', {
      name: 'Ordem de envio da faixa a',
    });
    expect(
      within(trail)
        .getAllByRole('button')
        .map((chip) => chip.textContent),
    ).toEqual(['#1', '#2', '#3', '⋯ 2', '#6']);

    fireEvent.click(
      within(trail).getByRole('button', {
        name: 'Ver os 6 comandos de a na lista',
      }),
    );
    expect(
      within(panel).getByRole('button', { name: 'Remover filtro da faixa a' }),
    ).toBeTruthy();
    expect(
      within(
        within(panel).getByRole('list', { name: 'Comandos' }),
      ).getAllByRole('listitem'),
    ).toHaveLength(6);
    fireEvent.click(
      within(panel).getByRole('button', { name: 'Remover filtro da faixa a' }),
    );
    expect(
      within(
        within(panel).getByRole('list', { name: 'Comandos' }),
      ).getAllByRole('listitem'),
    ).toHaveLength(7);
  });

  it('explains why a follower waits and asks before discarding', async () => {
    const { engine } = await mount('fifo');
    await enqueue(engine, ['a', 'b']);
    const panel = open();
    expect(
      within(panel).getByRole('button', { name: 'Fila global' }),
    ).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: /^#2 save/ }));
    const detail = within(panel).getByRole('region', {
      name: 'Detalhes do comando',
    });
    expect(detail.textContent).toContain('Aguardando o comando à frente');

    fireEvent.click(within(detail).getByRole('button', { name: 'Descartar' }));
    const confirm = within(detail).getByRole('alertdialog', {
      name: 'Confirmar descarte',
    });
    await act(async () => {
      fireEvent.click(
        within(confirm).getByRole('button', { name: 'Confirmar descarte' }),
      );
    });
    expect(engine.queue.list()).toHaveLength(1);
    expect(
      screen.getByRole('button', {
        name: 'Offline Query DevTools: 1 comando na fila',
      }),
    ).toBeTruthy();
  });

  it('names the record a command misses and shows the IDs received', async () => {
    const { engine, connectivity } = await mount();
    const site = (id: string) => ({ entity: 'site', id });
    engine.define({
      type: 'sites.create',
      subject: ({ id }: { id: string }) => site(id),
      serverId: (response: { id: string }) => response.id,
      execute: () => ({ id: '42' }),
    });
    engine.define({
      type: 'inspections.create',
      dependsOn: ({ siteId }: { siteId: string }) => [site(siteId)],
      execute: () => undefined,
    });
    await act(async () => {
      const lost = await engine.enqueue('sites.create', { id: 'tmp-1' });
      await engine.enqueue('inspections.create', { siteId: 'tmp-1' });
      await engine.enqueue('sites.create', { id: 'tmp-2' });
      await engine.discard(lost.id);
      connectivity.set('online');
      await engine.sync();
    });
    const panel = open();
    fireEvent.click(within(panel).getByRole('tab', { name: /^Histórico/ }));
    const history = within(panel).getByRole('list', { name: 'Histórico' });
    expect(history.textContent).toContain('ID do servidor recebido site');
    expect(history.textContent).toContain('tmp-2 → 42');

    fireEvent.click(
      within(history).getAllByRole('button', { name: 'Abrir #2' })[0],
    );
    const detail = within(panel).getByRole('region', {
      name: 'Detalhes do comando',
    });
    expect(detail.textContent).toContain('O comando cita site · tmp-1');
    expect(
      within(detail).queryByRole('button', { name: 'Reenviar' }),
    ).toBeNull();
  });

  it('pauses dispatches and reports a storage read failure', async () => {
    const { engine, inspector } = await mount();
    await enqueue(engine, ['a']);
    const panel = open();
    fireEvent.click(
      within(panel).getByRole('switch', { name: 'Pausar envios' }),
    );
    await act(async () => undefined);
    expect(within(panel).getByText('Envios pausados.')).toBeTruthy();

    inspector.readStorage = () => Promise.reject(new Error('quota'));
    await act(async () => {
      fireEvent.click(
        within(panel).getByRole('tab', { name: /Armazenamento/ }),
      );
    });
    expect(within(panel).getByRole('alert').textContent).toContain('quota');
  });
});
