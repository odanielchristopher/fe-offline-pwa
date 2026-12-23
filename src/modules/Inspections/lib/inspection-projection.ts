import type { Command } from '@shared/offline';

import type {
  AnswerItemPayload,
  CompleteInspectionPayload,
  CreateInspectionPayload,
  IInspection,
  InspectionView,
} from '../types';

import { InspectionCommandType } from './inspection-command-types';

/**
 * Applies the pending writes of the queue over the inspections read from the
 * server, so the technician sees what they did while offline.
 *
 * @remarks
 * The package will offer projections in Phase 8. Until then the module keeps
 * this one, limited to its own command types. Once a command is confirmed it
 * leaves the queue and the server state takes its place.
 */
export class InspectionProjection {
  /** Inspections of `technicianId`, newest first. */
  static apply(
    server: readonly IInspection[],
    commands: readonly Command[],
    technicianId: string,
  ): InspectionView[] {
    const views = new Map<string, InspectionView>();
    for (const inspection of server) {
      if (inspection.technicianId !== technicianId) continue;
      views.set(inspection.uid, {
        ...inspection,
        answers: { ...inspection.answers },
        pendingCount: 0,
        hasFailure: false,
      });
    }

    for (const command of [...commands].sort(
      (left, right) => left.sequence - right.sequence,
    )) {
      const view = InspectionProjection.applyCommand(views, command);
      if (!view) continue;
      view.pendingCount += 1;
      view.hasFailure ||= command.status === 'failed';
    }

    return [...views.values()]
      .filter((view) => view.technicianId === technicianId)
      .sort((left, right) => right.startedAt.localeCompare(left.startedAt));
  }

  private static applyCommand(
    views: Map<string, InspectionView>,
    command: Command,
  ): InspectionView | undefined {
    switch (command.type) {
      case InspectionCommandType.CREATE: {
        const payload = command.payload as CreateInspectionPayload;
        const existing = views.get(payload.uid);
        if (existing) return existing;
        const view: InspectionView = {
          ...payload,
          status: 'in-progress',
          answers: {},
          pendingCount: 0,
          hasFailure: false,
        };
        views.set(payload.uid, view);
        return view;
      }
      case InspectionCommandType.ANSWER: {
        const { uid, itemId, result, note } =
          command.payload as AnswerItemPayload;
        const view = views.get(uid);
        if (view) view.answers[itemId] = { result, note };
        return view;
      }
      case InspectionCommandType.COMPLETE: {
        const { uid, completedAt } =
          command.payload as CompleteInspectionPayload;
        const view = views.get(uid);
        if (view) {
          view.status = 'completed';
          view.completedAt = completedAt;
        }
        return view;
      }
      default:
        return undefined;
    }
  }
}
