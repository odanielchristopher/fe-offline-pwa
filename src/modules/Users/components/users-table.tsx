import { Avatar } from '@shared/components/ui/avatar';
import { Badge } from '@shared/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@shared/components/ui/table';

import type { IUser } from '../types';

function getInitials(name: string) {
  return name
    .split(' ')
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

export function UsersTable({ users }: { users: IUser[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Usuário</TableHead>
          <TableHead>E-mail</TableHead>
          <TableHead>Empresa</TableHead>
          <TableHead className="w-20 text-right">ID</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.map((user) => (
          <TableRow key={user.id}>
            <TableCell>
              <div className="flex min-w-48 items-center gap-3">
                <Avatar>{getInitials(user.name)}</Avatar>
                <span className="font-medium">{user.name}</span>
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
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
