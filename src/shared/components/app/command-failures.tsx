import { useState } from 'react';

import { Button } from '@shared/components/ui/button';
import { offlineEngine } from '@shared/lib/query-client';
import type { Command, FailureKind } from '@shared/offline';

const failureMessages: Record<FailureKind, string> = {
  network: 'A conexão falhou durante o envio.',
  transient: 'A API está temporariamente indisponível.',
  validation: 'A API recusou os dados enviados.',
  conflict: 'A alteração entrou em conflito com o estado no servidor.',
  permanent: 'A API recusou a operação.',
  expired: 'O comando venceu antes de ser enviado.',
  dependency:
    'A operação usa um cadastro que foi descartado ou não chegou ao servidor.',
};

type CommandFailuresProps = {
  commands: readonly Command[];
  isOnline: boolean;
  /** Accessible name of the list. */
  label: string;
  /** Title of each command type shown; other types are left out. */
  actions: Readonly<Record<string, string>>;
  /** What the command is about, shown under its title. */
  describe: (command: Command) => string;
};

/** Failed commands of a module, with retry and discard. */
export function CommandFailures({
  commands,
  isOnline,
  label,
  actions,
  describe,
}: CommandFailuresProps) {
  const [acting, setActing] = useState<string>();
  const [error, setError] = useState(false);
  const failures = commands.filter(
    ({ status, type }) => status === 'failed' && Object.hasOwn(actions, type),
  );

  async function resolve(command: Command, action: 'retry' | 'discard') {
    setActing(command.id);
    setError(false);
    try {
      if (action === 'retry') {
        await offlineEngine.retry(command.id);
        await offlineEngine.sync();
      } else {
        await offlineEngine.discard(command.id);
      }
    } catch {
      setError(true);
    } finally {
      setActing(undefined);
    }
  }

  if (failures.length === 0 && !error) {
    return null;
  }

  return (
    <section aria-label={label} className="space-y-2 p-4">
      <h2 className="font-medium">Falhas de sincronização</h2>
      {error && (
        <p role="alert" className="text-destructive">
          Não foi possível resolver a falha.
        </p>
      )}
      <ul className="space-y-2">
        {failures.map((command) => (
          <li key={command.id} className="space-y-2 rounded-lg border p-3">
            <p className="font-medium">{actions[command.type]}</p>
            <p className="text-sm text-muted-foreground">{describe(command)}</p>
            <p className="text-sm">
              {failureMessages[command.lastError?.kind ?? 'permanent']}
            </p>
            <div className="flex gap-2">
              {offlineEngine.canRetry(command.id) && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!isOnline || acting !== undefined}
                  onClick={() => void resolve(command, 'retry')}
                >
                  Tentar novamente
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                disabled={acting !== undefined}
                onClick={() => void resolve(command, 'discard')}
              >
                Descartar
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
