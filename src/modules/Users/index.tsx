import {
  PlusIcon,
  UsersThreeIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react';
import { useRef, useState, useSyncExternalStore } from 'react';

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
import { connectivity, offlineEngine } from '@shared/lib/query-client';
import { cn } from '@shared/lib/utils';
import { useCommands } from '@shared/offline';

import { UserCommandFailures } from './components/user-command-failures';
import { UserFormSheet } from './components/user-form-sheet';
import { UsersTable } from './components/users-table';
import {
  createUserMutationOptions,
  useCreateUser,
} from './hooks/use-create-user';
import {
  deleteUserMutationOptions,
  useDeleteUser,
} from './hooks/use-delete-user';
import {
  updateUserMutationOptions,
  useUpdateUser,
} from './hooks/use-update-user';
import { useUsers } from './hooks/use-users';
import type { IUser, UserPayload } from './types';

const PER_PAGE = 8;

export function Users() {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<IUser>();
  const [submission, setSubmission] = useState<{
    afterSequence: number;
    immediate: boolean;
  }>();
  const formSession = useRef(0);
  const [discardError, setDiscardError] = useState(false);
  const { page, setPage } = usePageParam();
  const { data, isLoading, isError, refetch, isPlaceholderData } = useUsers({
    page,
    perPage: PER_PAGE,
  });
  const companies = useCompanies({ page: 1, perPage: 100 });
  const createUser = useCreateUser();
  const updateUser = useUpdateUser();
  const deleteUser = useDeleteUser();
  const { commands, sendingIds } = useCommands(offlineEngine);
  const isOnline = useSyncExternalStore(
    (onChange) => connectivity.subscribe(onChange),
    () => connectivity.isOnline(),
    () => true,
  );
  const deleteType = deleteUserMutationOptions.mutationKey?.join('.');
  const deletions = commands.filter((command) => command.type === deleteType);
  const queuedDeletionIds = new Set(
    deletions.map((command) => command.payload as IUser['id']),
  );
  const sendingDeletion = deletions.find((command) =>
    sendingIds.includes(command.id),
  );

  usePageParam(data?.pages);

  function handleFormOpenChange(open: boolean) {
    if (!open) {
      formSession.current += 1;
    }
    setIsFormOpen(open);
  }

  function openCreateForm() {
    setSelectedUser(undefined);
    createUser.reset();
    updateUser.reset();
    setSubmission(undefined);
    setIsFormOpen(true);
  }

  function openEditForm(user: IUser) {
    setSelectedUser(user);
    createUser.reset();
    updateUser.reset();
    setSubmission(undefined);
    setIsFormOpen(true);
  }

  async function handleSave(payload: UserPayload) {
    const session = ++formSession.current;
    setSubmission({
      afterSequence: offlineEngine.queue.list().at(-1)?.sequence ?? 0,
      immediate:
        offlineEngine.getSyncSnapshot().canDispatch &&
        offlineEngine.queue.list().length === 0,
    });
    try {
      if (selectedUser) {
        await updateUser.mutateAsync({ id: selectedUser.id, ...payload });
      } else {
        await createUser.mutateAsync(payload);
      }
      if (formSession.current === session) {
        handleFormOpenChange(false);
      }
    } catch {
      // The mutation exposes the error to the form.
    }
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
    const command = deletions.find(({ payload }) => payload === user.id);
    if (!command) {
      return;
    }
    setDiscardError(false);
    try {
      await offlineEngine.discard(command.id);
      deleteUser.reset();
    } catch {
      setDiscardError(true);
    }
  }

  const formMutation = selectedUser ? updateUser : createUser;
  const formType = (
    selectedUser ? updateUserMutationOptions : createUserMutationOptions
  ).mutationKey?.join('.');
  const formCommand =
    submission && (formMutation.isPending || formMutation.isError)
      ? commands.find(
          (command) =>
            command.type === formType &&
            command.sequence > submission.afterSequence,
        )
      : undefined;
  const isFormQueued = Boolean(
    formMutation.isPending &&
    formCommand &&
    !sendingIds.includes(formCommand.id) &&
    (!submission?.immediate || !isOnline || formCommand.attempts > 0),
  );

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
          <UserCommandFailures commands={commands} isOnline={isOnline} />
          {(deleteUser.isError || discardError) && (
            <div className="m-4 flex items-start gap-3 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive">
              <WarningCircleIcon className="mt-0.5 size-5 shrink-0" />
              <p>
                {discardError
                  ? 'Não foi possível cancelar a exclusão. Tente novamente.'
                  : 'Não foi possível excluir o usuário. Tente novamente.'}
              </p>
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
                (sendingDeletion?.payload as IUser['id'] | undefined) ??
                (deleteUser.isPending ? deleteUser.variables : undefined)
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
        isQueued={isFormQueued}
        submitDisabled={formCommand?.status === 'failed'}
        error={
          formCommand?.status === 'failed'
            ? 'Resolva a falha na lista de sincronização antes de salvar novamente.'
            : formMutation.isError
              ? 'Não foi possível salvar o usuário. Tente novamente.'
              : undefined
        }
        onOpenChange={handleFormOpenChange}
        onSubmit={handleSave}
      />
    </section>
  );
}
