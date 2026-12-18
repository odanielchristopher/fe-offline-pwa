import type { EngineInspection } from '../engine/inspection';
import type { StorageDurability } from '../storage/offline-storage';

/** A current condition that the developer can investigate. */
export type InspectionWarning =
  | { type: 'unknown-handler' | 'stale-command'; commandId: string }
  | { type: 'blocked-lane'; lane: string | null; blockerId: string }
  | {
      type: 'insufficient-durability';
      actual: StorageDurability;
      minimum: StorageDurability;
    };

/** Warnings in effect and when the next one starts, if any. */
export type WarningEvaluation = Readonly<{
  warnings: readonly InspectionWarning[];
  nextCheckAt: number | null;
}>;

const DURABILITY_LEVEL = { memory: 0, session: 1, persistent: 2 };

/**
 * Derives warnings from an inspection. Pure: it never reads the clock.
 *
 * @remarks
 * Uses only the eligibility the engine already decided. A lane is blocked
 * when its head is failed or waiting for a handler and has followers.
 */
export class WarningEvaluator {
  private readonly staleAfterMs: number;
  private readonly minimumDurability?: StorageDurability;

  constructor(options: {
    staleAfterMs: number;
    minimumDurability?: StorageDurability;
  }) {
    if (!Number.isFinite(options.staleAfterMs) || options.staleAfterMs <= 0) {
      throw new RangeError(
        'The stale command age must be positive and finite.',
      );
    }
    this.staleAfterMs = options.staleAfterMs;
    this.minimumDurability = options.minimumDurability;
  }

  evaluate(
    inspection: EngineInspection,
    durability: StorageDurability,
    now: number,
  ): WarningEvaluation {
    const warnings: InspectionWarning[] = [];
    const blocked = new Map(
      inspection.lanes
        .filter(
          ({ commandIds, state }) =>
            commandIds.length > 1 &&
            (state === 'failed' || state === 'waiting-for-handler'),
        )
        .map(({ headId, lane }) => [headId, lane]),
    );
    let nextCheckAt = Infinity;

    for (const { command, hasHandler } of inspection.commands) {
      if (!hasHandler && command.status === 'pending') {
        warnings.push({ type: 'unknown-handler', commandId: command.id });
      }
      if (blocked.has(command.id)) {
        warnings.push({
          type: 'blocked-lane',
          lane: blocked.get(command.id)!,
          blockerId: command.id,
        });
      }
      const staleAt = command.createdAt + this.staleAfterMs;
      if (staleAt <= now) {
        warnings.push({ type: 'stale-command', commandId: command.id });
      } else {
        nextCheckAt = Math.min(nextCheckAt, staleAt);
      }
    }

    const minimum = this.minimumDurability;
    if (minimum && DURABILITY_LEVEL[durability] < DURABILITY_LEVEL[minimum]) {
      warnings.push({
        type: 'insufficient-durability',
        actual: durability,
        minimum,
      });
    }
    return {
      warnings,
      nextCheckAt: nextCheckAt === Infinity ? null : nextCheckAt,
    };
  }
}
