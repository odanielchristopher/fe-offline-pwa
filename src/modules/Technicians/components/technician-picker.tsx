import { UserCircleIcon, WarningCircleIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { ListLoading } from '@shared/components/app/list-feedback';
import { Button } from '@shared/components/ui/button';
import { technicianSession } from '@shared/lib/query-client';

import { useTechnicians } from '../hooks/use-technicians';

type TechnicianPickerProps = {
  /** Technician to leave out, such as the one already signed in. */
  exclude?: string | null;
  onSignedIn?: () => void;
};

/** Buttons that sign a technician in. */
export function TechnicianPicker({
  exclude,
  onSignedIn,
}: TechnicianPickerProps) {
  const technicians = useTechnicians();
  const [error, setError] = useState(false);

  async function signIn(technicianId: string) {
    setError(false);
    onSignedIn?.();
    try {
      await technicianSession.signIn(technicianId);
    } catch {
      setError(true);
    }
  }

  if (technicians.isLoading) {
    return <ListLoading />;
  }
  if (!technicians.data) {
    return (
      <p className="flex items-start gap-2 text-sm text-destructive">
        <WarningCircleIcon className="mt-0.5 size-4 shrink-0" />A lista de
        técnicos ainda não foi baixada. Conecte-se para entrar pela primeira
        vez.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {error && (
        <p role="alert" className="text-sm text-destructive">
          Não foi possível entrar. Tente novamente.
        </p>
      )}
      <ul className="grid gap-2">
        {technicians.data
          .filter(({ id }) => id !== exclude)
          .map((technician) => (
            <li key={technician.id}>
              <Button
                variant="outline"
                className="h-11 w-full justify-start"
                onClick={() => void signIn(technician.id)}
              >
                <UserCircleIcon className="size-5" />
                Entrar como {technician.name}
              </Button>
            </li>
          ))}
      </ul>
    </div>
  );
}
