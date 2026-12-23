import {
  BuildingsIcon,
  ClipboardTextIcon,
  UsersThreeIcon,
} from '@phosphor-icons/react';
import { NavLink } from 'react-router';

import { routes } from '@shared/config/Routes/routes';
import { cn } from '@shared/lib/utils';

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
} from '../ui/sidebar';

export function AppSidebar() {
  const links = [
    { to: routes.users, label: 'Usuários', icon: UsersThreeIcon },
    { to: routes.companies, label: 'Empresas', icon: BuildingsIcon },
    { to: routes.inspections, label: 'Vistorias', icon: ClipboardTextIcon },
  ];

  return (
    <Sidebar>
      <SidebarHeader className="border-b p-5">
        <p className="font-heading text-lg font-semibold">Painel de gestão</p>
        <p className="text-xs text-muted-foreground">Cadastros do sistema</p>
      </SidebarHeader>
      <SidebarContent className="p-2">
        <SidebarGroup className="gap-1">
          {links.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                  isActive &&
                    'bg-sidebar-accent text-sidebar-accent-foreground shadow-sm',
                )
              }
            >
              <Icon className="size-5" />
              <span>{label}</span>
            </NavLink>
          ))}
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="border-t p-4 text-xs text-muted-foreground">
        Demonstração do Offline Query
      </SidebarFooter>
    </Sidebar>
  );
}
