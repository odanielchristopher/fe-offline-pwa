import {
  BuildingsIcon,
  PlusIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';

import {
  ListEmpty,
  ListError,
  ListLoading,
} from '@shared/components/app/list-feedback';
import { ListPagination } from '@shared/components/app/list-pagination';
import { Button } from '@shared/components/ui/button';
import { Card, CardContent, CardHeader } from '@shared/components/ui/card';
import { usePageParam } from '@shared/hooks/use-page-param';
import { offlineQueryClient } from '@shared/lib/query-client';
import { cn } from '@shared/lib/utils';
import { useQueuedMutations } from '@shared/offline';

import { CompaniesTable } from './components/companies-table';
import { CompanyFormSheet } from './components/company-form-sheet';
import { useCompanies } from './hooks/use-companies';
import { useCreateCompany } from './hooks/use-create-company';
import {
  CompanyHasUsersError,
  deleteCompanyMutationOptions,
  useDeleteCompany,
} from './hooks/use-delete-company';
import { useUpdateCompany } from './hooks/use-update-company';
import type { CompanyPayload, ICompany } from './types';

const PER_PAGE = 8;

export function Companies() {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [selectedCompany, setSelectedCompany] = useState<ICompany>();
  const { page, setPage } = usePageParam();
  const { data, isLoading, isError, refetch, isPlaceholderData } = useCompanies(
    {
      page,
      perPage: PER_PAGE,
    },
  );
  const createCompany = useCreateCompany();
  const updateCompany = useUpdateCompany();
  const deleteCompany = useDeleteCompany();
  const queuedDeletions = useQueuedMutations<unknown, Error, ICompany['id']>(
    offlineQueryClient,
    {
      exact: true,
      mutationKey: deleteCompanyMutationOptions.mutationKey,
    },
  );

  const queuedDeletionIds = new Set(
    queuedDeletions.flatMap(({ variables }) =>
      variables === undefined ? [] : [variables],
    ),
  );

  usePageParam(data?.pages);

  function openCreateForm() {
    setSelectedCompany(undefined);
    createCompany.reset();
    updateCompany.reset();
    setIsFormOpen(true);
  }

  function openEditForm(company: ICompany) {
    setSelectedCompany(company);
    createCompany.reset();
    updateCompany.reset();
    setIsFormOpen(true);
  }

  async function handleSave(payload: CompanyPayload) {
    if (selectedCompany) {
      await updateCompany.mutateAsync({ id: selectedCompany.id, ...payload });
    } else {
      await createCompany.mutateAsync(payload);
    }

    setIsFormOpen(false);
  }

  function handleDelete(company: ICompany) {
    deleteCompany.reset();
    const confirmed = window.confirm(
      `Deseja realmente excluir a empresa “${company.name}”?`,
    );

    if (confirmed) {
      deleteCompany.mutate(company.id);
    }
  }

  async function handleDiscardDelete(company: ICompany) {
    const result = await offlineQueryClient.discardQueuedMutations<
      unknown,
      Error,
      ICompany['id']
    >({
      exact: true,
      mutationKey: deleteCompanyMutationOptions.mutationKey,
      predicate: (mutation) => mutation.state.variables === company.id,
    });

    if (result.discarded.length > 0) {
      deleteCompany.reset();
    }
  }

  const formMutation = selectedCompany ? updateCompany : createCompany;

  return (
    <section className="w-full space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-primary/10 p-3 text-primary">
            <BuildingsIcon className="size-6" />
          </span>
          <div>
            <h1 className="font-heading text-3xl font-semibold tracking-tight">
              Empresas
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Organizações disponíveis no sistema.
            </p>
          </div>
        </div>
        <Button className="sm:mt-1" onClick={openCreateForm}>
          <PlusIcon />
          Nova empresa
        </Button>
      </header>

      <Card className={cn('gap-0 py-0', isPlaceholderData && 'opacity-50')}>
        <CardHeader className="border-b py-4">
          <p className="font-semibold">Todas as empresas</p>
        </CardHeader>
        <CardContent className="p-0">
          {deleteCompany.isError && (
            <div className="m-4 flex items-start gap-3 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive">
              <WarningCircleIcon className="mt-0.5 size-5 shrink-0" />
              <p>
                {deleteCompany.error instanceof CompanyHasUsersError
                  ? 'Esta empresa possui usuários vinculados. Mova ou remova esses usuários antes de excluí-la.'
                  : 'Não foi possível excluir a empresa. Tente novamente.'}
              </p>
            </div>
          )}
          {isLoading && <ListLoading />}
          {isError && <ListError onRetry={() => void refetch()} />}
          {data && !isLoading && data.data.length === 0 && (
            <ListEmpty message="Nenhuma empresa cadastrada." />
          )}
          {data && !isLoading && data.data.length > 0 && (
            <CompaniesTable
              companies={data.data}
              queuedDeletionIds={queuedDeletionIds}
              deletingId={
                deleteCompany.isPending ? deleteCompany.variables : undefined
              }
              onEdit={openEditForm}
              onDelete={handleDelete}
              onDiscardDelete={(company) => void handleDiscardDelete(company)}
            />
          )}
        </CardContent>
        {data && !isLoading && data.data.length > 0 && (
          <ListPagination
            page={page}
            totalPages={data.pages}
            totalItems={data.items}
            onPageChange={setPage}
          />
        )}
      </Card>

      <CompanyFormSheet
        open={isFormOpen}
        company={selectedCompany}
        isSubmitting={formMutation.isPending}
        isQueued={formMutation.isPaused}
        error={
          formMutation.isError
            ? 'Não foi possível salvar a empresa. Tente novamente.'
            : undefined
        }
        onOpenChange={setIsFormOpen}
        onSubmit={handleSave}
      />
    </section>
  );
}
