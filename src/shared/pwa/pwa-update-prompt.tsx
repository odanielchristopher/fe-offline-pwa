import { useRegisterSW } from 'virtual:pwa-register/react';

export function PwaUpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh) {
    return null;
  }

  return (
    <aside
      aria-live="polite"
      className="fixed right-4 bottom-4 z-50 max-w-sm rounded-lg border bg-white p-4 text-slate-950 shadow-lg dark:bg-slate-950 dark:text-white"
    >
      <p className="font-medium">Uma atualização está disponível.</p>
      <p className="mt-1 text-sm opacity-75">
        Atualize agora para usar a versão mais recente do aplicativo.
      </p>
      <div className="mt-3 flex justify-end gap-2">
        <button
          className="rounded-md border px-3 py-2 text-sm"
          onClick={() => setNeedRefresh(false)}
          type="button"
        >
          Depois
        </button>
        <button
          className="rounded-md bg-slate-950 px-3 py-2 text-sm text-white dark:bg-white dark:text-slate-950"
          onClick={() => void updateServiceWorker(true)}
          type="button"
        >
          Atualizar
        </button>
      </div>
    </aside>
  );
}
