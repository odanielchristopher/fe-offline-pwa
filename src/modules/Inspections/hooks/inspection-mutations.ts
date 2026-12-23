import { useMutation } from '@tanstack/react-query';

import { Entity } from '@shared/config/entity';
import { QueryKeys } from '@shared/config/query-keys';
import { httpClient } from '@shared/lib/http-client';
import { queryClient, tanStackOfflineAdapter } from '@shared/lib/query-client';

import {
  InspectionCommandType,
  inspectionLane,
} from '../lib/inspection-command-types';
import { InspectionsApi } from '../lib/inspections-api';
import { upsertInspection } from '../lib/inspections-cache';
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
    mutationFn: async (payload: CreateInspectionPayload, { commandId }) => {
      const inspection = await inspectionsApi.create(payload, commandId);
      upsertInspection(queryClient, inspection);
      return inspection;
    },
    offline: {
      type: InspectionCommandType.CREATE,
      confirmation: 'local',
      lane: (payload) => inspectionLane(payload.uid),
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
      lane: (payload) => inspectionLane(payload.uid),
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
      lane: (payload) => inspectionLane(payload.uid),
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
