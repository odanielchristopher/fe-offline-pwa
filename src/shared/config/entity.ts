export const Entity = {
  COMPANY: 'company',
  USER: 'user',
  INSPECTION: 'inspection',
  SITE: 'site',
} as const;

export type Entity = (typeof Entity)[keyof typeof Entity];
