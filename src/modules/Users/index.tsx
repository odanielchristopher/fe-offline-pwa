import { UsersThreeIcon } from '@phosphor-icons/react';

import {
  ListEmpty,
  ListError,
  ListLoading,
} from '@shared/components/app/list-feedback';
import { ListPagination } from '@shared/components/app/list-pagination';
import { Card, CardContent, CardHeader } from '@shared/components/ui/card';
import { usePageParam } from '@shared/hooks/use-page-param';
import { cn } from '@shared/lib/utils';

import { UsersTable } from './components/users-table';
import { useUsers } from './hooks/use-users';

const PER_PAGE = 8;

export function Users() {
  const { page, setPage } = usePageParam();
  const { data, isLoading, isError, refetch, isPlaceholderData } = useUsers({
    page,
    perPage: PER_PAGE,
  });

  usePageParam(data?.pages);

  return (
    <section className="w-full space-y-6">
      <header className="flex items-start gap-3">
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
      </header>

      <Card className={cn('gap-0 py-0', isPlaceholderData && 'opacity-50')}>
        <CardHeader className="border-b py-4">
          <p className="font-semibold">Todos os usuários</p>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading && <ListLoading />}
          {isError && <ListError onRetry={() => void refetch()} />}

          {data && !isLoading && data.data.length === 0 && (
            <ListEmpty message="Nenhum usuário cadastrado." />
          )}
          {data && !isLoading && data.data.length > 0 && (
            <UsersTable users={data.data} />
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
    </section>
  );
}
