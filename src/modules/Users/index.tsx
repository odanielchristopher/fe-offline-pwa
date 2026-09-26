import {
  PlusIcon,
  UsersThreeIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';

import { useCompanies } from '@modules/Companies/hooks/use-companies';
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

import { UserFormSheet } from './components/user-form-sheet';
import { UsersTable } from './components/users-table';
import { useCreateUser } from './hooks/use-create-user';
import {
  deleteUserMutationOptions,
  useDeleteUser,
} from './hooks/use-delete-user';
import { useUpdateUser } from './hooks/use-update-user';
import { useUsers } from './hooks/use-users';
import type { IUser, UserPayload } from './types';

const PER_PAGE = 8;

export function Users() {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<IUser>();
  const { page, setPage } = usePageParam();
  const { data, isLoading, isError, refetch, isPlaceholderData } = useUsers({
    page,
    perPage: PER_PAGE,
  });
  const companies = useCompanies({ page: 1, perPage: 100 });
  const createUser = useCreateUser();
  const updateUser = useUpdateUser();
  const deleteUser = useDeleteUser();
  const queuedDeletions = useQueuedMutations<unknown, Error, IUser['id']>(
    offlineQueryClient,
    {
      exact: true,
      mutationKey: deleteUserMutationOptions.mutationKey,
    },
  );

  const queuedDeletionIds = new Set(
    queuedDeletions.flatMap(({ variables }) =>
      variables === undefined ? [] : [variables],
    ),
  );

  usePageParam(data?.pages);

  function openCreateForm() {
    setSelectedUser(undefined);
    createUser.reset();
    updateUser.reset();
    setIsFormOpen(true);
  }

  function openEditForm(user: IUser) {
    setSelectedUser(user);
    createUser.reset();
    updateUser.reset();
    setIsFormOpen(true);
  }

  async function handleSave(payload: UserPayload) {
    if (selectedUser) {
      await updateUser.mutateAsync({ id: selectedUser.id, ...payload });
    } else {
      await createUser.mutateAsync(payload);
    }

    setIsFormOpen(false);
  }

  function handleDelete(user: IUser) {
    deleteUser.reset();
    const confirmed = window.confirm(
      `Deseja realmente excluir o usuário “${user.name}”?`,
    );

    if (confirmed) {
      deleteUser.mutate(user.id);
    }
  }

  async function handleDiscardDelete(user: IUser) {
    const result = await offlineQueryClient.discardQueuedMutations<
      unknown,
      Error,
      IUser['id']
    >({
      exact: true,
      mutationKey: deleteUserMutationOptions.mutationKey,
      predicate: (mutation) => mutation.state.variables === user.id,
    });

    if (result.discarded.length > 0) {
      deleteUser.reset();
    }
  }

  const formMutation = selectedUser ? updateUser : createUser;

  return (
    <section className="w-full space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-primary/10 p-3 text-primary">
            <UsersThreeIcon className="size-6" />
          </span>
          <div>
            <h1 className="font-heading text-3xl font-semibold tracking-tight">
              Usuários
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Pessoas cadastradas e suas respectivas empresas.
            </p>
          </div>
        </div>
        <Button className="sm:mt-1" onClick={openCreateForm}>
          <PlusIcon />
          Novo usuário
        </Button>
      </header>

      <Card className={cn('gap-0 py-0', isPlaceholderData && 'opacity-50')}>
        <CardHeader className="border-b py-4">
          <p className="font-semibold">Todos os usuários</p>
        </CardHeader>
        <CardContent className="p-0">
          {deleteUser.isError && (
            <div className="m-4 flex items-start gap-3 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive">
              <WarningCircleIcon className="mt-0.5 size-5 shrink-0" />
              <p>Não foi possível excluir o usuário. Tente novamente.</p>
            </div>
          )}
          {isLoading && <ListLoading />}
          {isError && <ListError onRetry={() => void refetch()} />}

          {data && !isLoading && data.data.length === 0 && (
            <ListEmpty message="Nenhum usuário cadastrado." />
          )}
          {data && !isLoading && data.data.length > 0 && (
            <UsersTable
              users={data.data}
              queuedDeletionIds={queuedDeletionIds}
              deletingId={
                deleteUser.isPending ? deleteUser.variables : undefined
              }
              onEdit={openEditForm}
              onDelete={handleDelete}
              onDiscardDelete={(user) => void handleDiscardDelete(user)}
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

      <UserFormSheet
        open={isFormOpen}
        user={selectedUser}
        companies={companies.data?.data ?? []}
        isLoadingCompanies={companies.isLoading}
        isSubmitting={formMutation.isPending}
        isQueued={formMutation.isPaused}
        error={
          formMutation.isError
            ? 'Não foi possível salvar o usuário. Tente novamente.'
            : undefined
        }
        onOpenChange={setIsFormOpen}
        onSubmit={handleSave}
      />
    </section>
  );
}
