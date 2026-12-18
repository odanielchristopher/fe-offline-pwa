import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { lazy, Suspense } from 'react';
import { BrowserRouter } from 'react-router';

import { Router } from '@shared/config/Routes';
import { ThemeProvider } from '@shared/contexts/theme-provider';
import {
  offlineInspector,
  offlineQueryClient,
  restoreOfflineState,
} from '@shared/lib/query-client';
import { PwaUpdatePrompt } from '@shared/pwa/pwa-update-prompt';
import './index.css';

const OfflineDevTools = import.meta.env.DEV
  ? lazy(() =>
      import('@shared/offline/devtools/react').then((module) => ({
        default: module.OfflineDevTools,
      })),
    )
  : undefined;

export function App() {
  return (
    <PersistQueryClientProvider
      client={offlineQueryClient.queryClient}
      persistOptions={offlineQueryClient.persistOptions}
      onSuccess={restoreOfflineState}
    >
      <BrowserRouter>
        <ThemeProvider>
          <Router />
          <PwaUpdatePrompt />

          {OfflineDevTools && offlineInspector && (
            <Suspense fallback={null}>
              <OfflineDevTools
                inspector={offlineInspector}
                position="bottom-left"
              />
            </Suspense>
          )}
          <ReactQueryDevtools initialIsOpen={false} />
        </ThemeProvider>
      </BrowserRouter>
    </PersistQueryClientProvider>
  );
}
