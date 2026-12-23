export const Entity = {
  COMPANY: 'company',
  USER: 'user',
  INSPECTION: 'inspection',
} as const;

export type Entity = (typeof Entity)[keyof typeof Entity];
