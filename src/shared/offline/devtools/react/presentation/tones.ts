/** Visual tone. Class names are literal so Tailwind can find them. */
export type Tone = Readonly<{
  text: string;
  bg: string;
  border: string;
  dot: string;
}>;

export const TONES = {
  ready: {
    text: 'oq:text-ready',
    bg: 'oq:bg-ready/12',
    border: 'oq:border-ready/35',
    dot: 'oq:bg-ready',
  },
  sending: {
    text: 'oq:text-sending',
    bg: 'oq:bg-sending/13',
    border: 'oq:border-sending/40',
    dot: 'oq:bg-sending',
  },
  backoff: {
    text: 'oq:text-backoff',
    bg: 'oq:bg-backoff/12',
    border: 'oq:border-backoff/35',
    dot: 'oq:bg-backoff',
  },
  failed: {
    text: 'oq:text-failed',
    bg: 'oq:bg-failed/12',
    border: 'oq:border-failed/40',
    dot: 'oq:bg-failed',
  },
  queued: {
    text: 'oq:text-queued',
    bg: 'oq:bg-queued/10',
    border: 'oq:border-queued/30',
    dot: 'oq:bg-queued',
  },
  handler: {
    text: 'oq:text-handler',
    bg: 'oq:bg-handler/13',
    border: 'oq:border-handler/40',
    dot: 'oq:bg-handler',
  },
  paused: {
    text: 'oq:text-paused',
    bg: 'oq:bg-paused/12',
    border: 'oq:border-paused/40',
    dot: 'oq:bg-paused',
  },
} as const satisfies Record<string, Tone>;
