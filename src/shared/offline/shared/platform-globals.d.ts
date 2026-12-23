/**
 * The only host APIs the core uses, declared for the type check that runs
 * without the DOM library (`tsconfig.offline-core.json`).
 *
 * @remarks
 * Browsers, Node and React Native provide all of them, except that
 * `crypto.getRandomValues` may need a polyfill in React Native; without
 * `crypto`, give the engine `generateId`. Platform adapters (IndexedDB, Web
 * Storage, `navigator.onLine`) live outside the core and are checked with the
 * application. Adding a global here means the core now depends on it.
 */

declare function setTimeout(handler: () => void, timeout?: number): unknown;
declare function clearTimeout(handle?: unknown): void;
declare function setInterval(handler: () => void, timeout?: number): unknown;
declare function clearInterval(handle?: unknown): void;
declare function queueMicrotask(callback: () => void): void;

declare const console: { warn(...data: unknown[]): void };

// `var`, unlike `const`, also types `globalThis.crypto`.
// eslint-disable-next-line no-var
declare var crypto:
  | {
      randomUUID?(): string;
      getRandomValues?<T extends Uint8Array>(array: T): T;
    }
  | undefined;
