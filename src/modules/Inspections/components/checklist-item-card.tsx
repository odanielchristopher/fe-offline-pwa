import { useState } from 'react';

import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';

import { answerLabels } from '../lib/inspection-labels';
import { AnswerResult, type IAnswer, type IChecklistItem } from '../types';

type ChecklistItemCardProps = {
  item: IChecklistItem;
  answer: IAnswer | undefined;
  disabled: boolean;
  onAnswer: (answer: IAnswer) => void;
};

const results = Object.values(AnswerResult);

/** One checklist item: a result and an optional note. */
export function ChecklistItemCard({
  item,
  answer,
  disabled,
  onAnswer,
}: ChecklistItemCardProps) {
  const [note, setNote] = useState(answer?.note ?? '');
  const noteId = `note-${item.id}`;

  function saveNote() {
    if (answer && note.trim() !== answer.note) {
      onAnswer({ result: answer.result, note: note.trim() });
    }
  }

  return (
    <li className="space-y-3 p-4">
      <p className="font-medium" id={`item-${item.id}`}>
        {item.order}. {item.label}
      </p>
      <div
        role="group"
        aria-labelledby={`item-${item.id}`}
        className="flex flex-wrap gap-2"
      >
        {results.map((result) => (
          <Button
            key={result}
            size="sm"
            variant={answer?.result === result ? 'default' : 'outline'}
            aria-pressed={answer?.result === result}
            disabled={disabled}
            onClick={() => onAnswer({ result, note: note.trim() })}
          >
            {answerLabels[result]}
          </Button>
        ))}
      </div>
      <div className="space-y-1">
        <label htmlFor={noteId} className="sr-only">
          Observação sobre {item.label}
        </label>
        <Input
          id={noteId}
          value={note}
          placeholder={
            answer ? 'Observação (opcional)' : 'Escolha um resultado primeiro'
          }
          disabled={disabled || !answer}
          onChange={(event) => setNote(event.target.value)}
          onBlur={saveNote}
        />
      </div>
    </li>
  );
}
