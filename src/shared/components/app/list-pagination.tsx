import { CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react';

import { Button } from '@shared/components/ui/button';

interface ListPaginationProps {
  page: number;
  totalPages: number;
  totalItems: number;
  onPageChange: (page: number) => void;
}

export function ListPagination({
  page,
  totalPages,
  totalItems,
  onPageChange,
}: ListPaginationProps) {
  return (
    <div className="flex flex-col gap-3 border-t bg-muted/20 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-muted-foreground">
        {totalItems} {totalItems === 1 ? 'registro' : 'registros'}
      </p>

      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="Página anterior"
        >
          <CaretLeftIcon />
          <span className="hidden sm:inline">Anterior</span>
        </Button>
        <span className="min-w-24 text-center text-sm font-medium">
          Página {page} de {totalPages}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label="Próxima página"
        >
          <span className="hidden sm:inline">Próxima</span>
          <CaretRightIcon />
        </Button>
      </div>
    </div>
  );
}
