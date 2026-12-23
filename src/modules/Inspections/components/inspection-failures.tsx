import { CommandFailures } from '@shared/components/app/command-failures';
import type { Command } from '@shared/offline';

import {
  commandInspectionUid,
  InspectionCommandType,
} from '../lib/inspection-command-types';
import type { InspectionView } from '../types';

const actions: Record<string, string> = {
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
    const uid = commandInspectionUid(command);
    const inspection = inspections.find((view) => view.uid === uid);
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
