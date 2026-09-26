import { WarningCircleIcon } from '@phosphor-icons/react';

import { Button } from '@shared/components/ui/button';
import { Skeleton } from '@shared/components/ui/skeleton';

export function ListLoading() {
  return (
    <div className="space-y-3 p-4" aria-label="Carregando registros">
      {Array.from({ length: 6 }, (_, index) => (
        <Skeleton key={index} className="h-14 w-full" />
      ))}
    </div>
  );
}

export function ListError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex min-h-72 flex-col items-center justify-center gap-3 p-6 text-center">
      <span className="rounded-full bg-destructive/10 p-3 text-destructive">
        <WarningCircleIcon className="size-6" />
      </span>
      <div>
        <p className="font-semibold">Não foi possível carregar os dados</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Verifique se a API está em execução e tente novamente.
        </p>
      </div>
      <Button variant="outline" onClick={onRetry}>
        Tentar novamente
      </Button>
    </div>
  );
}

export function ListEmpty({ message }: { message: string }) {
  return (
    <div className="flex min-h-72 items-center justify-center p-6 text-center text-sm text-muted-foreground">
      {message}
    </div>
  );
}
