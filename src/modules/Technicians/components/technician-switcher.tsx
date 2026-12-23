import { SignOutIcon, UserCircleIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { Button } from '@shared/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@shared/components/ui/dialog';
import { technicianSession } from '@shared/lib/query-client';

import { useTechnicianSession } from '../hooks/use-technician-session';
import { useTechnicians } from '../hooks/use-technicians';

import { TechnicianPicker } from './technician-picker';

/** The signed-in technician, with change and sign-out. */
export function TechnicianSwitcher() {
  const session = useTechnicianSession();
  const technicians = useTechnicians();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);

  if (session.status !== 'signed-in') {
    return null;
  }
  const name =
    technicians.data?.find(({ id }) => id === session.technicianId)?.name ??
    session.technicianId;

  async function signOut() {
    setOpen(false);
    setError(false);
    try {
      await technicianSession.signOut();
    } catch {
      setError(true);
    }
  }

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        aria-label={`Técnico: ${name}. Trocar técnico`}
        onClick={() => setOpen(true)}
      >
        <UserCircleIcon className="size-4" />
        <span className="max-w-32 truncate">{name}</span>
      </Button>
      {error && (
        <span role="alert" className="text-xs text-destructive">
          Não foi possível sair.
        </span>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>Trocar técnico</DialogTitle>
          <DialogDescription>
            {name} está usando o aparelho. As alterações não enviadas ficam na
            fila de quem as fez.
          </DialogDescription>
          <TechnicianPicker
            exclude={session.technicianId}
            onSignedIn={() => setOpen(false)}
          />
          <Button variant="ghost" onClick={() => void signOut()}>
            <SignOutIcon />
            Sair
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
