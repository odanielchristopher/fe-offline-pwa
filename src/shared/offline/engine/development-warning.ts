declare const process: { env: { NODE_ENV?: string } };

/** Emits an opt-in development warning in Node or after bundler substitution. */
export function warnInDevelopment(message: string): void {
  let development = false;
  try {
    development = process.env.NODE_ENV === 'development';
  } catch {
    // In an unbundled browser there is no Node environment.
  }
  if (development) {
    // eslint-disable-next-line no-console
    console.warn(message);
  }
}
