export const QueryKeys = {
  USERS: (...args: unknown[]) => ['users', ...args] as const,
  COMPANIES: (...args: unknown[]) => ['companies', ...args] as const,
  TECHNICIANS: (...args: unknown[]) => ['technicians', ...args] as const,
  SITES: (...args: unknown[]) => ['sites', ...args] as const,
  CHECKLIST_ITEMS: (...args: unknown[]) =>
    ['checklist-items', ...args] as const,
  INSPECTIONS: (...args: unknown[]) => ['inspections', ...args] as const,
} as const;
