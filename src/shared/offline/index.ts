/**
 * Reusable offline command infrastructure with React and TanStack Query integrations.
 *
 * @packageDocumentation
 *
 * @remarks
 * Import engine and v1 APIs from this entrypoint, including APIs
 * for applications using snapshot persistence and paused mutations.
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
  type EnqueueOptions,
  type StoredCommands,
} from './commands/command-queue';
export type {
  Command,
  CommandDependency,
  CommandError,
  CommandEvent,
  CommandPatch,
  CommandSubject,
  QueueSnapshot,
  FailureKind,
} from './commands/command';
export {
  filterBySubject,
  type SubjectFilter,
} from './commands/command-subject';
export { OfflineEngine, type SubjectDiscard } from './engine/offline-engine';
export type {
  OfflineEngineOptions,
  RetiredAction,
} from './engine/engine-options';
export type { EngineEvent, EngineEventOf } from './engine/engine-events';
export {
  CommandDependencyError,
  CommandDiscardedError,
  CommandExpiredError,
  CommandMigrationError,
  CommandOwnerChangedError,
  CommandRetiredError,
} from './engine/errors';
export type {
  CommandCompaction,
  CommandContext,
  CommandDefinition,
  CommandMigrations,
  CommandSendContext,
  ResolveId,
} from './engine/command-registry';
export {
  OwnerScopedStore,
  type OwnerChange,
  type OwnerChangeAction,
  type OwnerOptions,
} from './engine/owner/owner-scope';
export type { ExpiryPolicy } from './engine/lifecycle/expiry-evaluator';
export {
  TanStackOfflineAdapter,
  type OfflineConfirmation,
  type OfflineMutationOptions,
  type TanStackCommandDefinition,
  type TanStackOfflineAdapterOptions,
} from './integrations/tanstack-query/tanstack-offline-adapter';
export { useCommands } from './integrations/react/use-commands';

export type { SyncReport } from './engine/sync/sync-report';
export type {
  SyncOptions,
  SyncSnapshot,
  TerminalFailure,
} from './engine/sync/sync-types';
export {
  BatchSyncTransport,
  SingleCommandTransport,
  SyncTransport,
  type BatchCommand,
  type SyncDispatch,
  type SyncResult,
} from './engine/sync/sync-transport';

export type {
  CommandEligibility,
  EngineInspection,
  InspectedCommand,
  InspectedLane,
  WaitingReason,
} from './engine/inspection';
export { SyncPauseSource } from './engine/sync/sync-pause-source';
export type { RetryOptions } from './engine/sync/retry-policy';
