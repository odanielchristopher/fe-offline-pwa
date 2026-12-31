import { CommandFailures } from '@shared/components/app/command-failures';
import type { Command } from '@shared/offline';

import { InspectionCommandType } from '../lib/inspection-command-types';
import { SiteCommandType } from '../lib/site-commands';
import type { InspectionView, ISite } from '../types';

const actions: Record<string, string> = {
  [SiteCommandType.CREATE]: 'Cadastro de local',
  [InspectionCommandType.CREATE]: 'Início de vistoria',
  [InspectionCommandType.ANSWER]: 'Resposta de item',
  [InspectionCommandType.COMPLETE]: 'Conclusão de vistoria',
};

type InspectionFailuresProps = {
  commands: readonly Command[];
  isOnline: boolean;
  inspections: readonly InspectionView[];
  siteName: (siteId: string) => string;
};

export function InspectionFailures({
  commands,
  isOnline,
  inspections,
  siteName,
}: InspectionFailuresProps) {
  function describe(command: Command): string {
    if (command.type === SiteCommandType.CREATE) {
      return (command.payload as ISite).name;
    }
    const inspection = inspections.find(
      ({ uid }) => uid === command.subject?.id,
    );
    return inspection ? siteName(inspection.siteId) : command.id;
  }

  return (
    <CommandFailures
      commands={commands}
      isOnline={isOnline}
      label="Falhas de sincronização de vistorias"
      actions={actions}
      describe={describe}
    />
  );
}
