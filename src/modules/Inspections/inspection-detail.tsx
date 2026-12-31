import {
  ArrowLeftIcon,
  CheckCircleIcon,
  MapPinIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';

import { useTechnicianSession } from '@modules/Technicians/hooks/use-technician-session';
import { ListLoading } from '@shared/components/app/list-feedback';
import { Button } from '@shared/components/ui/button';
import { Card, CardContent, CardHeader } from '@shared/components/ui/card';
import { routes } from '@shared/config/Routes/routes';
import { useIsOnline } from '@shared/hooks/use-is-online';
import { filterBySubject } from '@shared/offline';

import { ChecklistItemCard } from './components/checklist-item-card';
import { InspectionFailures } from './components/inspection-failures';
import { InspectionStatus } from './components/inspection-status';
import { SitePickerSheet } from './components/site-picker-sheet';
import {
  useAnswerItem,
  useChangeInspectionSite,
  useCompleteInspection,
} from './hooks/inspection-mutations';
import { useChecklistItems } from './hooks/inspection-queries';
import { useInspections } from './hooks/use-inspections';
import { useSites } from './hooks/use-sites';
import { inspectionSubject } from './lib/inspection-command-types';
import { formatDateTime } from './lib/inspection-labels';
import { findUnsentCreation } from './lib/unsent-creation';
import type { IAnswer } from './types';

export function InspectionDetail() {
  const { uid } = useParams<{ uid: string }>();
  const { technicianId } = useTechnicianSession();
  const technician = technicianId ?? '';
  const isOnline = useIsOnline();
  const { sites, isLoading: isLoadingSites, findSite } = useSites();
  const items = useChecklistItems();
  const { inspections, commands, isLoading } = useInspections(technician);
  const answerItem = useAnswerItem();
  const completeInspection = useCompleteInspection();
  const changeSite = useChangeInspectionSite();
  const [isPickingSite, setIsPickingSite] = useState(false);
  const inspection = inspections.find((view) => view.uid === uid);
  const siteName = (siteId: string) => findSite(siteId)?.name ?? 'Local';

  if (!inspection) {
    return isLoading ? (
      <ListLoading />
    ) : (
      <section className="space-y-4">
        <BackLink />
        <p className="text-sm text-muted-foreground">
          Vistoria não encontrada para este técnico.
        </p>
      </section>
    );
  }

  const site = findSite(inspection.siteId);
  const checklist = items.data ?? [];
  const answered = checklist.filter(
    ({ id }) => inspection.answers[id] !== undefined,
  ).length;
  const canChangeSite =
    findUnsentCreation(commands, inspection.uid) !== undefined;
  const isCompleted = inspection.status === 'completed';
  const canComplete =
    !isCompleted && checklist.length > 0 && answered === checklist.length;

  function answer(itemId: string, value: IAnswer) {
    if (!inspection) return;
    answerItem.mutate({
      uid: inspection.uid,
      technicianId: inspection.technicianId,
      itemId,
      ...value,
    });
  }

  function complete() {
    if (!inspection) return;
    completeInspection.mutate({
      uid: inspection.uid,
      technicianId: inspection.technicianId,
      completedAt: new Date().toISOString(),
    });
  }

  return (
    <section className="w-full space-y-6">
      <BackLink />
      <header className="space-y-2">
        <h1 className="font-heading text-3xl font-semibold tracking-tight">
          {site?.name ?? 'Vistoria'}
        </h1>
        {site && (
          <p className="text-sm text-muted-foreground">{site.address}</p>
        )}
        <p className="text-xs text-muted-foreground">
          Iniciada em {formatDateTime(inspection.startedAt)}
          {inspection.completedAt &&
            ` · concluída em ${formatDateTime(inspection.completedAt)}`}
        </p>
        <InspectionStatus inspection={inspection} />
        {canChangeSite && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              changeSite.reset();
              setIsPickingSite(true);
            }}
          >
            <MapPinIcon />
            Trocar local
          </Button>
        )}
      </header>

      <Card className="gap-0 py-0">
        <CardHeader className="flex flex-row items-center justify-between border-b py-4">
          <p className="font-semibold">Checklist</p>
          <p className="text-sm text-muted-foreground">
            {answered} de {checklist.length} itens respondidos
          </p>
        </CardHeader>
        <CardContent className="p-0">
          <InspectionFailures
            commands={filterBySubject(
              commands,
              inspectionSubject(inspection.uid),
            )}
            isOnline={isOnline}
            inspections={inspections}
            siteName={siteName}
          />
          {(answerItem.isError ||
            completeInspection.isError ||
            changeSite.isError) && (
            <div className="m-4 flex items-start gap-3 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive">
              <WarningCircleIcon className="mt-0.5 size-5 shrink-0" />
              <p>Não foi possível guardar a alteração. Tente novamente.</p>
            </div>
          )}
          {items.isLoading && <ListLoading />}
          {!items.isLoading && !items.data && (
            <p className="p-4 text-sm text-destructive">
              Os itens do checklist ainda não foram baixados. Conecte-se para
              continuar.
            </p>
          )}
          <ul className="divide-y">
            {checklist.map((item) => (
              <ChecklistItemCard
                key={item.id}
                item={item}
                answer={inspection.answers[item.id]}
                disabled={isCompleted}
                onAnswer={(value) => answer(item.id, value)}
              />
            ))}
          </ul>
        </CardContent>
      </Card>

      {!isCompleted && (
        <div className="flex flex-col items-end gap-2">
          <Button disabled={!canComplete} onClick={complete}>
            <CheckCircleIcon />
            Concluir vistoria
          </Button>
          {!canComplete && (
            <p className="text-xs text-muted-foreground">
              Responda todos os itens para concluir.
            </p>
          )}
        </div>
      )}

      <SitePickerSheet
        title="Trocar local"
        description="A vistoria ainda não foi enviada, então o local pode ser corrigido."
        open={isPickingSite}
        sites={sites}
        isLoading={isLoadingSites}
        onOpenChange={setIsPickingSite}
        onSelect={(site) => {
          setIsPickingSite(false);
          changeSite.mutate({ uid: inspection.uid, siteId: site.id });
        }}
      />
    </section>
  );
}

function BackLink() {
  return (
    <Link
      to={routes.inspections}
      className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeftIcon className="size-4" />
      Vistorias
    </Link>
  );
}
