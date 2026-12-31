import type {
  DefaultError,
  MutationFunction,
  MutationFunctionContext,
  MutationKey,
  QueryClient,
  UseMutationOptions,
} from '@tanstack/react-query';

import type { Command } from '../../commands/command';
import type {
  CommandDefinition,
  CommandMigrations,
  CommandSendContext,
} from '../../engine/command-registry';
import { warnInDevelopment } from '../../engine/development-warning';
import type { OfflineEngine } from '../../engine/offline-engine';

/** Moment when a mutation reports success to its caller. */
export type OfflineConfirmation = 'server' | 'local';

/** Metadata available for writes that complete outside the calling mutation. */
export type TanStackCommandDefinition = CommandDefinition &
  Pick<MutationFunctionContext, 'mutationKey' | 'meta'>;

/** Defaults and background success policy for one adapter. */
export type TanStackOfflineAdapterOptions<C extends OfflineConfirmation> = {
  confirmation?: C;
  queryClient: QueryClient;
  /** Called after a locally confirmed or restored command completes. */
  onBackgroundSuccess?: (
    definition: TanStackCommandDefinition,
    result: unknown,
    queryClient: QueryClient,
  ) => unknown;
};

type ConfirmedData<T, P, C extends OfflineConfirmation> = C extends 'local'
  ? Command<P>
  : T;

/** Native mutation options and the offline confirmation and type overrides. */
export type OfflineMutationOptions<
  TData,
  TError,
  TVariables,
  TOnMutateResult,
  C extends OfflineConfirmation,
> = Omit<
  UseMutationOptions<
    ConfirmedData<NoInfer<TData>, NoInfer<TVariables>, C>,
    TError,
    TVariables,
    TOnMutateResult
  >,
  'mutationFn'
> & {
  mutationFn: (
    variables: TVariables,
    context: MutationFunctionContext & CommandSendContext,
  ) => Promise<TData>;
  offline?: {
    confirmation?: C;
    type?: string;
    /** The entity a command changes. Its lane, unless `lane` is declared. */
    subject?: CommandDefinition<TVariables>['subject'];
    lane?: CommandDefinition<TVariables>['lane'];
    /** The records a command refers to, whose queued writes go first. */
    dependsOn?: CommandDefinition<TVariables>['dependsOn'];
    /** The server's ID of the subject, read from what `mutationFn` returns. */
    serverId?: CommandDefinition<TVariables, NoInfer<TData>>['serverId'];
    /** Joins repeated writes about a subject while they wait. */
    compact?: CommandDefinition<TVariables>['compact'];
    /** Current payload format. Defaults to 1. */
    version?: number;
    /** Steps from each older payload version to the next one. */
    migrate?: CommandMigrations;
    /** Former type names whose stored commands become this type. */
    replaces?: readonly string[];
    /** Validity of this type's commands. Overrides the engine's policy. */
    expiry?: CommandDefinition['expiry'];
  };
};

function commandType(
  key: MutationKey | undefined,
  explicitType?: string,
): string {
  if (explicitType) {
    return explicitType;
  }
  if (
    !key?.length ||
    key.some(
      (part) =>
        part !== null &&
        (typeof part === 'object' || typeof part === 'function'),
    )
  ) {
    throw new TypeError(
      'Offline mutations require a primitive mutationKey or an explicit offline.type.',
    );
  }
  return key.map(String).join('.');
}

/**
 * Registers an offline command while producing native TanStack mutation options.
 *
 * @remarks
 * TanStack runs the enqueue step even when offline. The engine owns dispatch,
 * retries and FIFO order. Mutation callbacks receive the outcome selected by
 * the confirmation strategy.
 */
export class TanStackOfflineAdapter<C extends OfflineConfirmation = 'server'> {
  private readonly engine: OfflineEngine;
  private readonly queryClient: QueryClient;
  private readonly confirmation: OfflineConfirmation;
  private readonly localConfirmations = new WeakSet<object>();
  private readonly definitions = new Map<
    string,
    {
      definition: TanStackCommandDefinition;
      mutationFn: MutationFunction;
    }
  >();
  private readonly unsubscribe: () => void;

  constructor(
    engine: OfflineEngine,
    options: TanStackOfflineAdapterOptions<C>,
  ) {
    this.engine = engine;
    this.queryClient = options.queryClient;
    this.confirmation = options.confirmation ?? 'server';
    this.unsubscribe = options.onBackgroundSuccess
      ? engine.on('completed', (event) => {
          if (!event.awaited) {
            const definition = this.definitions.get(
              event.command.type,
            )?.definition;
            if (definition) {
              // Start after the engine has settled its own command lifecycle.
              void Promise.resolve().then(() =>
                options.onBackgroundSuccess?.(
                  definition,
                  event.result,
                  this.queryClient,
                ),
              );
            }
          }
        })
      : () => undefined;
  }

  /**
   * Declares a type and wraps its handler in an enqueueing mutation function.
   *
   * @remarks
   * Key parts are joined by dots. Supply a stable `offline.type` for complex
   * keys or to disambiguate keys that would produce the same type.
   */
  mutationOptions<
    TData,
    TError = DefaultError,
    TVariables = void,
    TOnMutateResult = unknown,
    Confirmation extends OfflineConfirmation = C,
  >(
    options: OfflineMutationOptions<
      TData,
      TError,
      TVariables,
      TOnMutateResult,
      Confirmation
    >,
  ): UseMutationOptions<
    ConfirmedData<TData, TVariables, Confirmation>,
    TError,
    TVariables,
    TOnMutateResult
  > & {
    mutationFn: MutationFunction<
      ConfirmedData<TData, TVariables, Confirmation>,
      TVariables
    >;
  } {
    const { offline, mutationFn, ...native } = options;
    const type = commandType(native.mutationKey, offline?.type);
    const current = this.definitions.get(type);
    if (current?.mutationFn !== mutationFn) {
      const context = {
        client: this.queryClient,
        mutationKey: native.mutationKey,
        meta: native.meta,
      };
      const definition = {
        type,
        mutationKey: native.mutationKey,
        meta: native.meta,
        subject: offline?.subject,
        lane: offline?.lane,
        dependsOn: offline?.dependsOn,
        serverId: offline?.serverId,
        compact: offline?.compact,
        version: offline?.version,
        migrate: offline?.migrate,
        replaces: offline?.replaces,
        expiry: offline?.expiry,
        execute: (payload: TVariables, commandContext: CommandSendContext) =>
          mutationFn(payload, { ...context, ...commandContext }),
      };
      this.engine.define(definition);
      if (!current) {
        this.definitions.set(type, {
          definition: definition as TanStackCommandDefinition,
          mutationFn: mutationFn as MutationFunction,
        });
      }
    }
    if (native.retry !== undefined) {
      warnInDevelopment(
        `TanStack retry is disabled for offline command "${type}".`,
      );
    }
    const confirmation = offline?.confirmation ?? this.confirmation;
    const execute: MutationFunction<
      ConfirmedData<TData, TVariables, Confirmation>,
      TVariables
    > = (payload) =>
      (confirmation === 'local'
        ? this.engine.enqueue(type, payload)
        : this.engine.send<TData>(type, payload)) as Promise<
        ConfirmedData<TData, TVariables, Confirmation>
      >;
    if (confirmation === 'local') {
      this.localConfirmations.add(execute);
    }
    return {
      ...native,
      networkMode: 'always',
      retry: false,
      scope: undefined,
      mutationFn: execute,
    };
  }

  /**
   * Identifies mutation functions that this adapter wraps for local confirmation.
   *
   * @remarks
   * Pass `mutation.options.mutationFn` from a MutationCache callback to defer
   * server-side success effects until `onBackgroundSuccess`.
   */
  isLocalConfirmation<TVariables>(
    mutationFn: MutationFunction<unknown, TVariables> | undefined,
  ): boolean {
    return mutationFn !== undefined && this.localConfirmations.has(mutationFn);
  }

  /** Releases the adapter's subscription to background completions. */
  dispose(): void {
    this.unsubscribe();
  }
}
