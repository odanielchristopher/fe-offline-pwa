export const Entity = {
  COMPANY: 'company',
  USER: 'user',
} as const;

export type Entity = (typeof Entity)[keyof typeof Entity];
