import { useSyncExternalStore } from 'react';

import { Button } from '@shared/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@shared/components/ui/dialog';
import { ownerChangePrompt } from '@shared/lib/query-client';
import { pluralize } from '@shared/utils/functions/pluralize';

import { useTechnicians } from '../hooks/use-technicians';

/**
 * Asked when another technician signs in while the previous one still has
 * writes on this device. Closing the dialog keeps them.
 */
export function OwnerChangeDialog() {
  const change = useSyncExternalStore(
    ownerChangePrompt.subscribe,
    ownerChangePrompt.getSnapshot,
    ownerChangePrompt.getSnapshot,
  );
  const technicians = useTechnicians();
  const nameOf = (id: string) =>
    technicians.data?.find((technician) => technician.id === id)?.name ?? id;

  return (
    <Dialog
      open={change !== null}
      onOpenChange={(open) => {
        if (!open) ownerChangePrompt.answer('keep');
      }}
    >
      {change && (
        <DialogContent>
          <DialogTitle>Alterações de {nameOf(change.previous)}</DialogTitle>
          <DialogDescription>
            {nameOf(change.previous)} deixou{' '}
            {pluralize(change.pendingCount, 'alteração', 'alterações')} sem
            enviar neste aparelho. Elas podem ficar guardadas até{' '}
            {nameOf(change.previous)} entrar de novo, ou ser apagadas agora.
          </DialogDescription>
          <DialogFooter>
            <Button
              variant="destructive"
              onClick={() => ownerChangePrompt.answer('clear')}
            >
              Apagar alterações
            </Button>
            <Button onClick={() => ownerChangePrompt.answer('keep')}>
              Guardar para depois
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
