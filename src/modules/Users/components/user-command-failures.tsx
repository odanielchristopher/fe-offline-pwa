import { CommandFailures } from '@shared/components/app/command-failures';
import type { Command } from '@shared/offline';

const actions: Record<string, string> = {
  'users.create': 'Criação de usuário',
  'users.update': 'Edição de usuário',
  'users.delete': 'Exclusão de usuário',
};

function userLabel(command: Command): string {
  if (typeof command.payload === 'string') {
    return command.payload;
  }
  const { payload } = command;
  if (
    typeof payload === 'object' &&
    payload !== null &&
    'name' in payload &&
    typeof payload.name === 'string'
  ) {
    return payload.name;
  }
  return command.id;
}

export function UserCommandFailures({
  commands,
  isOnline,
}: {
  commands: readonly Command[];
  isOnline: boolean;
}) {
  return (
    <CommandFailures
      commands={commands}
      isOnline={isOnline}
      label="Falhas de sincronização de usuários"
      actions={actions}
      describe={userLabel}
    />
  );
}
