/** Largest delay accepted by setTimeout and setInterval in browsers. */
export const MAX_TIMER_DELAY = 2_147_483_647;

/** Clamps a delay to the range a browser timer accepts. */
export function timerDelay(ms: number): number {
  return Math.min(Math.max(0, ms), MAX_TIMER_DELAY);
}
