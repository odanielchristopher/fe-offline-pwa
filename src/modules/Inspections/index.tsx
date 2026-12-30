import {
  CaretRightIcon,
  ClipboardTextIcon,
  PlusIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';
import { Link, generatePath, useNavigate } from 'react-router';

import { useTechnicianSession } from '@modules/Technicians/hooks/use-technician-session';
import {
  ListEmpty,
  ListError,
  ListLoading,
} from '@shared/components/app/list-feedback';
import { Button } from '@shared/components/ui/button';
import { Card, CardContent, CardHeader } from '@shared/components/ui/card';
import { routes } from '@shared/config/Routes/routes';
import { useIsOnline } from '@shared/hooks/use-is-online';

import { InspectionFailures } from './components/inspection-failures';
import { InspectionStatus } from './components/inspection-status';
import { SitePickerSheet } from './components/site-picker-sheet';
import { useCreateInspection } from './hooks/inspection-mutations';
import { useChecklistItems, useSites } from './hooks/inspection-queries';
import { useInspections } from './hooks/use-inspections';
import { formatDateTime } from './lib/inspection-labels';
import type { ISite } from './types';

export function Inspections() {
  const { technicianId } = useTechnicianSession();
  const technician = technicianId ?? '';
  const navigate = useNavigate();
  const isOnline = useIsOnline();
  const [isPickingSite, setIsPickingSite] = useState(false);
  const sites = useSites();
  const items = useChecklistItems();
  const { inspections, commands, isLoading, isError, refetch } =
    useInspections(technician);
  const createInspection = useCreateInspection();
  const siteOf = (siteId: string) =>
    sites.data?.find((site) => site.id === siteId);
  const siteName = (siteId: string) => siteOf(siteId)?.name ?? 'Local';
  const itemCount = items.data?.length;

  async function start(site: ISite) {
    const uid = crypto.randomUUID();
    try {
      await createInspection.mutateAsync({
        uid,
        siteId: site.id,
        technicianId: technician,
        startedAt: new Date().toISOString(),
      });
      setIsPickingSite(false);
      void navigate(generatePath(routes.inspection, { uid }));
    } catch {
      // The mutation exposes the error below.
    }
  }

  return (
    <section className="w-full space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-primary/10 p-3 text-primary">
            <ClipboardTextIcon className="size-6" />
          </span>
          <div>
            <h1 className="font-heading text-3xl font-semibold tracking-tight">
              Vistorias
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Checklists de campo do técnico, preenchidos com ou sem conexão.
            </p>
          </div>
        </div>
        <Button
          className="sm:mt-1"
          onClick={() => {
            createInspection.reset();
            setIsPickingSite(true);
          }}
        >
          <PlusIcon />
          Nova vistoria
        </Button>
      </header>

      <Card className="gap-0 py-0">
        <CardHeader className="border-b py-4">
          <p className="font-semibold">Minhas vistorias</p>
        </CardHeader>
        <CardContent className="p-0">
          <InspectionFailures
            commands={commands}
            isOnline={isOnline}
            inspections={inspections}
            siteName={siteName}
          />
          {createInspection.isError && (
            <div className="m-4 flex items-start gap-3 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive">
              <WarningCircleIcon className="mt-0.5 size-5 shrink-0" />
              <p>Não foi possível começar a vistoria. Tente novamente.</p>
            </div>
          )}
          {isLoading && inspections.length === 0 && <ListLoading />}
          {isError && inspections.length === 0 && (
            <ListError onRetry={() => void refetch()} />
          )}
          {!isLoading && !isError && inspections.length === 0 && (
            <ListEmpty message="Nenhuma vistoria ainda." />
          )}
          {inspections.length > 0 && (
            <ul className="divide-y">
              {inspections.map((inspection) => {
                const site = siteOf(inspection.siteId);
                const answered = Object.keys(inspection.answers).length;
                return (
                  <li key={inspection.uid}>
                    <Link
                      to={generatePath(routes.inspection, {
                        uid: inspection.uid,
                      })}
                      className="flex items-center gap-4 p-4 transition-colors hover:bg-muted/50"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="font-medium">{site?.name ?? 'Local'}</p>
                        <p className="text-xs text-muted-foreground">
                          Iniciada em {formatDateTime(inspection.startedAt)}
                          {itemCount !== undefined &&
                            ` · ${answered} de ${itemCount} itens`}
                        </p>
                        <InspectionStatus inspection={inspection} />
                      </div>
                      <CaretRightIcon className="size-4 text-muted-foreground" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <SitePickerSheet
        title="Nova vistoria"
        description="Escolha o local. A vistoria começa neste aparelho, mesmo sem conexão."
        open={isPickingSite}
        sites={sites.data}
        isLoading={sites.isLoading}
        onOpenChange={setIsPickingSite}
        onSelect={(site) => void start(site)}
      />
    </section>
  );
}
