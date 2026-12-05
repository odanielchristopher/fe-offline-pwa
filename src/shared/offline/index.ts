/**
 * Reusable offline infrastructure for React applications using TanStack Query.
 *
 * @packageDocumentation
 *
 * @remarks
 * Import consumer-facing APIs only from this entrypoint. Files below
 * `adapters`, `core`, `ports` and `react` are implementation layout and
 * are not separate public entrypoints.
 */

export {
  ConnectivityMonitor,
  type ConnectivityListener,
  type ConnectivityStatus,
} from './connectivity/connectivity-monitor';
export {
  HealthCheckConnectivity,
  type HealthCheckConnectivityOptions,
} from './connectivity/health-check-connectivity';
export {
  NavigatorConnectivity,
  type NavigatorConnectivityOptions,
} from './connectivity/navigator-connectivity';
export { TanStackConnectivityBridge } from './integrations/tanstack-query/tanstack-connectivity-bridge';
export {
  IndexedDbPersister,
  type IndexedDbPersisterOptions,
} from './adapters/indexed-db-persister';
export { OfflineMutationRegistry } from './core/offline-mutation-registry';
export { OfflineQueryClient } from './core/offline-query-client';
export { OfflinePersister } from './ports/offline-persister';
export {
  useOfflineStatus,
  type OfflineStatus,
} from './react/use-offline-status';
export {
  isQueuedMutation,
  useIsMutationQueued,
  useQueuedMutations,
  type QueuedMutation,
} from './react/use-queued-mutations';
export type {
  DiscardQueuedMutationReason,
  DiscardQueuedMutationRejection,
  DiscardQueuedMutationsResult,
  OfflineConnectivityConfig,
  OfflineMutationMeta,
  OfflineQueryMeta,
  MutationOfflineStrategy,
  OfflineMutationConfig,
  OfflinePersistenceConfig,
  OfflinePersistOptions,
  OfflineQueryClientOptions,
  OfflineSyncConfig,
  PersistenceStrategy,
  QueuedMutationFilters,
  QueuedMutationReference,
} from './types';
export {
  OfflineStorage,
  type StorageDurability,
} from './storage/offline-storage';
export { MemoryStorage } from './storage/memory-storage';
export { WebStorage, type WebStorageOptions } from './storage/web-storage';
export {
  IndexedDbStorage,
  type IndexedDbStorageOptions,
} from './storage/indexed-db-storage';
export {
  CommandQueue,
  type CommandQueueOptions,
} from './commands/command-queue';
export type {
  Command,
  CommandError,
  CommandEvent,
  CommandPatch,
  QueueSnapshot,
} from './commands/command';
export {
  CommandDiscardedError,
  OfflineEngine,
  type EngineEvent,
  type OfflineEngineOptions,
} from './engine/offline-engine';
export type { CommandDefinition } from './engine/command-registry';
