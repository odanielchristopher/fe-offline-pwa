import type {
  Command,
  CommandError,
  FailureKind,
} from '../../commands/command';
import type { ConnectivityMonitor } from '../../connectivity/connectivity-monitor';
import { positiveInteger } from '../../shared/positive-integer';

/** Retry limits. Delays double from the initial value up to the maximum. */
export type RetryOptions = {
  maxAttempts?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
};

/** What a failed send changes in a command. */
export type FailureDecision = Readonly<{
  kind: FailureKind;
  attempts: number;
  retryAttempts: number;
  lastError: CommandError;
  /** Present when the command should be retried after this instant. */
  nextAttemptAt?: number;
}>;

type Dependencies = {
  connectivity: ConnectivityMonitor;
  retry?: RetryOptions;
  classifyError?: (error: unknown, command: Command) => FailureKind;
  isNetworkError?: (error: unknown) => boolean;
};

/**
 * Classifies a failed send and decides between backoff and terminal failure.
 *
 * @remarks
 * Only `network` and `transient` failures count toward `maxAttempts`; any
 * other kind is terminal at once.
 */
export class RetryPolicy {
  private readonly deps: Dependencies;
  private readonly maxAttempts: number;
  private readonly initialDelayMs: number;
  private readonly maxDelayMs: number;

  constructor(deps: Dependencies) {
    this.deps = deps;
    this.maxAttempts = positiveInteger(
      deps.retry?.maxAttempts ?? 5,
      'Retry attempts',
    );
    this.initialDelayMs = positiveInteger(
      deps.retry?.initialDelayMs ?? 1_000,
      'Initial retry delay',
    );
    this.maxDelayMs = positiveInteger(
      deps.retry?.maxDelayMs ?? 30_000,
      'Maximum retry delay',
    );
  }

  /** Uses the application's classifier, then connectivity, then `permanent`. */
  classify(error: unknown, command: Command): FailureKind {
    const { classifyError, isNetworkError, connectivity } = this.deps;
    return (
      classifyError?.(error, command) ??
      (!connectivity.isOnline() || isNetworkError?.(error)
        ? 'network'
        : 'permanent')
    );
  }

  /** Records one more attempt and schedules a retry when one is left. */
  decide(
    command: Command,
    error: unknown,
    kind: FailureKind,
    now: number,
  ): FailureDecision {
    const attempts = command.attempts + 1;
    const retryable = kind === 'network' || kind === 'transient';
    const retryAttempts = (command.retryAttempts ?? 0) + Number(retryable);
    const lastError: CommandError = {
      kind,
      name: error instanceof Error ? error.name : 'Error',
      message: error instanceof Error ? error.message : String(error),
    };
    if (!retryable || retryAttempts >= this.maxAttempts) {
      return { kind, attempts, retryAttempts, lastError };
    }
    const delay = Math.min(
      this.maxDelayMs,
      this.initialDelayMs * 2 ** (retryAttempts - 1),
    );
    return {
      kind,
      attempts,
      retryAttempts,
      lastError,
      nextAttemptAt: now + delay,
    };
  }
}
