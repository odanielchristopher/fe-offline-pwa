import { AnswerResult, type InspectionView } from '../types';

export const answerLabels: Record<AnswerResult, string> = {
  [AnswerResult.CONFORMING]: 'Conforme',
  [AnswerResult.NON_CONFORMING]: 'Não conforme',
  [AnswerResult.NOT_APPLICABLE]: 'Não se aplica',
};

export const statusLabels: Record<InspectionView['status'], string> = {
  'in-progress': 'Em andamento',
  completed: 'Concluída',
};

const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
});

export function formatDateTime(value: string): string {
  return dateTime.format(new Date(value));
}
