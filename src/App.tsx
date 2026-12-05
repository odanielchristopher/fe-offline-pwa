import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { BrowserRouter } from 'react-router';

import { Router } from '@shared/config/Routes';
import { ThemeProvider } from '@shared/contexts/theme-provider';
import {
  offlineQueryClient,
  restoreOfflineState,
} from '@shared/lib/query-client';
import { PwaUpdatePrompt } from '@shared/pwa/pwa-update-prompt';
import './index.css';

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

          <ReactQueryDevtools initialIsOpen={false} />
        </ThemeProvider>
      </BrowserRouter>
    </PersistQueryClientProvider>
  );
}
