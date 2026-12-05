import { PencilSimpleIcon, TrashIcon, XIcon } from '@phosphor-icons/react';

import { Avatar } from '@shared/components/ui/avatar';
import { Badge } from '@shared/components/ui/badge';
import { Button } from '@shared/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@shared/components/ui/table';

import type { IUser } from '../types';

interface UsersTableProps {
  users: IUser[];
  deletingId?: IUser['id'];
  queuedDeletionIds: ReadonlySet<IUser['id']>;
  onEdit: (user: IUser) => void;
  onDelete: (user: IUser) => void;
  onDiscardDelete: (user: IUser) => void;
}

function getInitials(name: string) {
  return name
    .split(' ')
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

export function UsersTable({
  users,
  deletingId,
  queuedDeletionIds,
  onEdit,
  onDelete,
  onDiscardDelete,
}: UsersTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Usuário</TableHead>
          <TableHead>E-mail</TableHead>
          <TableHead>Empresa</TableHead>
          <TableHead className="w-20 text-right">ID</TableHead>
          <TableHead className="w-24 text-right">Ações</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.map((user) => {
          const isQueuedForDeletion = queuedDeletionIds.has(user.id);

          return (
            <TableRow
              key={user.id}
              className={isQueuedForDeletion ? 'opacity-60' : undefined}
            >
              <TableCell>
                <div className="flex min-w-48 items-center gap-3">
                  <Avatar>{getInitials(user.name)}</Avatar>
                  <div>
                    <span className="font-medium">{user.name}</span>
                    {isQueuedForDeletion && (
                      <p className="text-xs text-amber-700 dark:text-amber-400">
                        Exclusão pendente
                      </p>
                    )}
                  </div>
                </div>
              </TableCell>
              <TableCell className="min-w-56 text-muted-foreground">
                {user.email}
              </TableCell>
              <TableCell>
                <Badge
                  className={
                    user.company
                      ? undefined
                      : 'border-border bg-muted text-muted-foreground'
                  }
                >
                  {user.company?.name ?? 'Sem empresa'}
                </Badge>
              </TableCell>
              <TableCell className="text-right text-muted-foreground">
                #{user.id}
              </TableCell>
              <TableCell>
                <div className="flex justify-end gap-1">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Editar ${user.name}`}
                    disabled={isQueuedForDeletion}
                    onClick={() => onEdit(user)}
                  >
                    <PencilSimpleIcon />
                  </Button>
                  {isQueuedForDeletion ? (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Cancelar exclusão de ${user.name}`}
                      title="Cancelar exclusão pendente"
                      disabled={deletingId === user.id}
                      onClick={() => onDiscardDelete(user)}
                    >
                      <XIcon />
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={deletingId === user.id}
                      aria-label={`Excluir ${user.name}`}
                      onClick={() => onDelete(user)}
                    >
                      <TrashIcon />
                    </Button>
                  )}
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
