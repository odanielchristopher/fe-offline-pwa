import { useMutation } from '@tanstack/react-query';

import { Entity } from '@shared/config/entity';
import { QueryKeys } from '@shared/config/query-keys';
import { httpClient } from '@shared/lib/http-client';
import {
  offlineEngine,
  queryClient,
  tanStackOfflineAdapter,
} from '@shared/lib/query-client';

import {
  InspectionCommandType,
  inspectionSubject,
} from '../lib/inspection-command-types';
import { InspectionsApi } from '../lib/inspections-api';
import { upsertInspection } from '../lib/inspections-cache';
import { siteSubject } from '../lib/site-commands';
import { findUnsentCreation } from '../lib/unsent-creation';
import type {
  AnswerItemPayload,
  CompleteInspectionPayload,
  CreateInspectionPayload,
} from '../types';

export const inspectionsApi = new InspectionsApi(httpClient);

/*
 * Field profile: a write resolves as soon as it is stored on the device
 * (`confirmation: 'local'`). The screen shows it through the projection and
 * the queue sends it when there is connection.
 */

export const createInspectionMutationOptions =
  tanStackOfflineAdapter.mutationOptions({
    mutationKey: QueryKeys.INSPECTIONS('create'),
    mutationFn: async (
      payload: CreateInspectionPayload,
      { commandId, resolveId },
    ) => {
      const inspection = await inspectionsApi.create(
        // The site may have been created offline, under a temporary ID.
        { ...payload, siteId: resolveId(Entity.SITE, payload.siteId) },
        commandId,
      );
      upsertInspection(queryClient, inspection);
      return inspection;
    },
    offline: {
      type: InspectionCommandType.CREATE,
      confirmation: 'local',
      subject: ({ uid }) => inspectionSubject(uid),
      dependsOn: ({ siteId }) => [siteSubject(siteId)],
    },
    meta: { invalidates: [Entity.INSPECTION] },
  });

export const answerItemMutationOptions = tanStackOfflineAdapter.mutationOptions(
  {
    mutationKey: QueryKeys.INSPECTIONS('answer'),
    mutationFn: async (payload: AnswerItemPayload, { commandId }) => {
      const inspection = await inspectionsApi.answer(payload, commandId);
      upsertInspection(queryClient, inspection);
      return inspection;
    },
    offline: {
      type: InspectionCommandType.ANSWER,
      confirmation: 'local',
      subject: ({ uid }) => inspectionSubject(uid),
      // Items do not depend on each other, so a new answer to one of them may
      // go ahead of the answers to the others.
      compact: (previous, next) =>
        previous.itemId === next.itemId ? next : undefined,
    },
    meta: { invalidates: [Entity.INSPECTION] },
  },
);

export const completeInspectionMutationOptions =
  tanStackOfflineAdapter.mutationOptions({
    mutationKey: QueryKeys.INSPECTIONS('complete'),
    mutationFn: async (payload: CompleteInspectionPayload, { commandId }) => {
      const inspection = await inspectionsApi.complete(payload, commandId);
      upsertInspection(queryClient, inspection);
      return inspection;
    },
    offline: {
      type: InspectionCommandType.COMPLETE,
      confirmation: 'local',
      subject: ({ uid }) => inspectionSubject(uid),
    },
    meta: { invalidates: [Entity.INSPECTION] },
  });

export function useCreateInspection() {
  return useMutation(createInspectionMutationOptions);
}

export function useAnswerItem() {
  return useMutation(answerItemMutationOptions);
}

export function useCompleteInspection() {
  return useMutation(completeInspectionMutationOptions);
}

/**
 * Corrects the site of an inspection that was never sent, by editing its
 * creation in the queue. No other request is needed.
 */
export function useChangeInspectionSite() {
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ uid, siteId }: { uid: string; siteId: string }) => {
      const creation = findUnsentCreation(offlineEngine.queue.list(), uid);
      if (!creation) {
        throw new Error(`The creation of inspection "${uid}" already left.`);
      }
      await offlineEngine.edit(creation.id, { ...creation.payload, siteId });
    },
  });
}
