import { Outlet } from 'react-router';

import { AppSidebar } from '@shared/components/app/app-sidebar';
import { OfflineStatus } from '@shared/components/app/offline-status';
import { ThemeSwitcher } from '@shared/components/app/theme-switcher';
import { SidebarProvider, SidebarTrigger } from '@shared/components/ui/sidebar';

export function AppLayout() {
  return (
    <SidebarProvider>
      <AppSidebar />
      <div className="min-w-0 flex-1">
        <header className="flex h-16 items-center justify-between border-b px-4 sm:px-6">
          <SidebarTrigger />
          <div className="flex items-center gap-3">
            <OfflineStatus />

            <ThemeSwitcher />
          </div>
        </header>
        <main className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </SidebarProvider>
  );
}
