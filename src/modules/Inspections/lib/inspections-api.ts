import type { AxiosInstance } from 'axios';

import { idempotencyHeaders } from '@shared/lib/http-client';

import type {
  AnswerItemPayload,
  CompleteInspectionPayload,
  CreateInspectionPayload,
  IInspection,
} from '../types';

/** The inspection a command refers to is not on the server. */
export class InspectionNotFoundError extends Error {
  constructor(uid: string) {
    super(`Inspection "${uid}" was not found on the server.`);
    this.name = 'InspectionNotFoundError';
  }
}

/**
 * Inspection endpoints of the demonstration API.
 *
 * @remarks
 * A real API would accept the ID generated on the device and offer one
 * endpoint per answer. json-server always assigns its own ID and replaces
 * nested objects on PATCH, so the device ID goes in `uid` and each write looks
 * the inspection up by it before changing it. Every write still carries the
 * command ID as `Idempotency-Key`.
 */
export class InspectionsApi {
  private readonly http: AxiosInstance;

  constructor(http: AxiosInstance) {
    this.http = http;
  }

  async list(technicianId: string): Promise<IInspection[]> {
    const response = await this.http.get<IInspection[]>('/inspections', {
      params: { technicianId },
    });
    return response.data;
  }

  async create(
    payload: CreateInspectionPayload,
    key: string,
  ): Promise<IInspection> {
    const response = await this.http.post<IInspection>(
      '/inspections',
      { ...payload, status: 'in-progress', answers: {} },
      { headers: idempotencyHeaders(key) },
    );
    return response.data;
  }

  async answer(payload: AnswerItemPayload, key: string): Promise<IInspection> {
    const { uid, itemId, result, note } = payload;
    const inspection = await this.find(uid);
    const response = await this.http.patch<IInspection>(
      `/inspections/${inspection.id}`,
      { answers: { ...inspection.answers, [itemId]: { result, note } } },
      { headers: idempotencyHeaders(key) },
    );
    return response.data;
  }

  async complete(
    payload: CompleteInspectionPayload,
    key: string,
  ): Promise<IInspection> {
    const inspection = await this.find(payload.uid);
    const response = await this.http.patch<IInspection>(
      `/inspections/${inspection.id}`,
      { status: 'completed', completedAt: payload.completedAt },
      { headers: idempotencyHeaders(key) },
    );
    return response.data;
  }

  private async find(uid: string): Promise<IInspection> {
    const response = await this.http.get<IInspection[]>('/inspections', {
      params: { uid },
    });
    const [inspection] = response.data;
    if (!inspection) throw new InspectionNotFoundError(uid);
    return inspection;
  }
}
