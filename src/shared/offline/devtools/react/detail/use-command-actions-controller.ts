import { useState } from 'react';

type Input = Readonly<{
  id: string;
  onRetry: (id: string) => Promise<void>;
  onDiscard: (id: string) => Promise<void>;
}>;

/** Retry and discard with an inline confirmation, a pending flag and the error. */
export function useCommandActionsController({ id, onRetry, onDiscard }: Input) {
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function act(action: (id: string) => Promise<void>) {
    setPending(true);
    setError(undefined);
    try {
      await action(id);
      setConfirming(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setPending(false);
    }
  }

  return {
    confirming,
    pending,
    error,
    askDiscard: () => setConfirming(true),
    cancelDiscard: () => setConfirming(false),
    retry: () => void act(onRetry),
    discard: () => void act(onDiscard),
  };
}
