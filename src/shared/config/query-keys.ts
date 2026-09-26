export const QueryKeys = {
  USERS: (...args: unknown[]) => ['users', ...args] as const,
  COMPANIES: (...args: unknown[]) => ['companies', ...args] as const,
} as const;
