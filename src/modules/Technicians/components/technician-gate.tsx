import { IdentificationBadgeIcon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';

import { ListLoading } from '@shared/components/app/list-feedback';
import { Card, CardContent, CardHeader } from '@shared/components/ui/card';

import { useTechnicianSession } from '../hooks/use-technician-session';

import { TechnicianPicker } from './technician-picker';

/**
 * Simulated sign-in. The offline queue belongs to the signed-in technician,
 * so nothing that writes is shown before one is chosen.
 */
export function TechnicianGate({ children }: { children: ReactNode }) {
  const session = useTechnicianSession();

  if (session.status === 'signed-in') {
    return children;
  }
  if (session.status !== 'signed-out') {
    return <ListLoading />;
  }

  return (
    <section className="mx-auto w-full max-w-md">
      <Card>
        <CardHeader className="space-y-2">
          <span className="w-fit rounded-xl bg-primary/10 p-3 text-primary">
            <IdentificationBadgeIcon className="size-6" />
          </span>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            Quem está usando o aparelho?
          </h1>
          <p className="text-sm text-muted-foreground">
            Cada técnico tem a sua fila de alterações. Não há senha: este login
            é simulado para a demonstração.
          </p>
        </CardHeader>
        <CardContent>
          <TechnicianPicker />
        </CardContent>
      </Card>
    </section>
  );
}
