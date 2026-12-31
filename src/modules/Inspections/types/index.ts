export interface ISite {
  id: string;
  name: string;
  address: string;
}

/** A site as the technician sees it. */
export type SiteView = ISite & {
  /** State of its creation, while it is in the queue of this device. */
  sync?: 'pending' | 'failed';
};

export interface IChecklistItem {
  id: string;
  order: number;
  label: string;
}

export const AnswerResult = {
  CONFORMING: 'conforming',
  NON_CONFORMING: 'non-conforming',
  NOT_APPLICABLE: 'not-applicable',
} as const;

export type AnswerResult = (typeof AnswerResult)[keyof typeof AnswerResult];

export interface IAnswer {
  result: AnswerResult;
  note: string;
}

export interface IInspection {
  /** Server ID, assigned by json-server. */
  id: string;
  /** ID generated on the device; every command refers to the inspection by it. */
  uid: string;
  siteId: string;
  technicianId: string;
  status: 'in-progress' | 'completed';
  startedAt: string;
  completedAt?: string;
  answers: Record<string, IAnswer>;
}

export type CreateInspectionPayload = Pick<
  IInspection,
  'uid' | 'siteId' | 'technicianId' | 'startedAt'
>;

export type AnswerItemPayload = IAnswer & {
  uid: string;
  technicianId: string;
  itemId: string;
};

export type CompleteInspectionPayload = {
  uid: string;
  technicianId: string;
  completedAt: string;
};

/** An inspection as the technician sees it: server state plus pending writes. */
export type InspectionView = Omit<IInspection, 'id'> & {
  /** `undefined` while the creation has not reached the server. */
  id?: string;
  /** Writes of this inspection still in the queue. */
  pendingCount: number;
  /** Some write of this inspection failed and waits for a decision. */
  hasFailure: boolean;
};
