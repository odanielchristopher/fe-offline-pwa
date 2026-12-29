import { useEffect, useRef, useState } from 'react';

import type { EngineInspection } from '../../../engine/inspection';
import { explain } from '../presentation/command-explanation';
import { commandFields } from '../presentation/command-fields';
import type { Entry } from '../presentation/command-reason';
import { STATES } from '../presentation/states';

/** How long "Copiado" stays on the button. */
const COPIED_FOR_MS = 1400;

type Input = Readonly<{
  entry: Entry;
  inspection: EngineInspection;
  now: number;
}>;

/** Texts of the detail and copying its ID or payload. */
export function useCommandDetailController({ entry, inspection, now }: Input) {
  const { command, eligibility } = entry;
  const [copied, setCopied] = useState<'id' | 'payload'>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  function copy(kind: 'id' | 'payload') {
    const value =
      kind === 'id' ? command.id : JSON.stringify(command.payload, null, 2);
    void navigator.clipboard?.writeText(value).catch(() => undefined);
    setCopied(kind);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(undefined), COPIED_FOR_MS);
  }

  const [headline, text] = explain(entry, inspection, now);
  return {
    state: STATES[eligibility.state],
    sending: eligibility.state === 'sending',
    headline,
    text,
    fields: commandFields(entry, inspection, now),
    copied,
    copy,
  };
}
