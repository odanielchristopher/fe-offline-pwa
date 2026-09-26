import {
  BuildingsIcon,
  MapPinIcon,
  PencilSimpleIcon,
  XIcon,
  TrashIcon,
} from '@phosphor-icons/react';

import { Button } from '@shared/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@shared/components/ui/table';

import type { ICompany } from '../types';

interface CompaniesTableProps {
  companies: ICompany[];
  deletingId?: ICompany['id'];
  queuedDeletionIds: ReadonlySet<ICompany['id']>;
  onEdit: (company: ICompany) => void;
  onDelete: (company: ICompany) => void;
  onDiscardDelete: (company: ICompany) => void;
}

export function CompaniesTable({
  companies,
  deletingId,
  queuedDeletionIds,
  onEdit,
  onDelete,
  onDiscardDelete,
}: CompaniesTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Empresa</TableHead>
          <TableHead>Endereço</TableHead>
          <TableHead className="w-20 text-right">ID</TableHead>
          <TableHead className="w-24 text-right">Ações</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {companies.map((company) => {
          const isQueuedForDeletion = queuedDeletionIds.has(company.id);

          return (
            <TableRow
              key={company.id}
              className={isQueuedForDeletion ? 'opacity-60' : undefined}
            >
              <TableCell>
                <div className="flex min-w-56 items-center gap-3">
                  <span className="rounded-lg bg-primary/10 p-2 text-primary">
                    <BuildingsIcon className="size-5" />
                  </span>
                  <div>
                    <span className="font-medium">{company.name}</span>
                    {isQueuedForDeletion && (
                      <p className="text-xs text-amber-700 dark:text-amber-400">
                        Exclusão pendente
                      </p>
                    )}
                  </div>
                </div>
              </TableCell>
              <TableCell>
                <div className="flex min-w-72 items-center gap-2 text-muted-foreground">
                  <MapPinIcon className="size-4 shrink-0" />
                  {company.address}
                </div>
              </TableCell>
              <TableCell className="text-right text-muted-foreground">
                #{company.id}
              </TableCell>
              <TableCell>
                <div className="flex justify-end gap-1">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Editar ${company.name}`}
                    disabled={isQueuedForDeletion}
                    onClick={() => onEdit(company)}
                  >
                    <PencilSimpleIcon />
                  </Button>
                  {isQueuedForDeletion ? (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Cancelar exclusão de ${company.name}`}
                      title="Cancelar exclusão pendente"
                      onClick={() => onDiscardDelete(company)}
                    >
                      <XIcon />
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={deletingId === company.id}
                      aria-label={`Excluir ${company.name}`}
                      onClick={() => onDelete(company)}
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
