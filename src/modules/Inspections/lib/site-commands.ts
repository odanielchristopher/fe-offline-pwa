import { Entity } from '@shared/config/entity';
import type { CommandSubject } from '@shared/offline';

/** Stable command types about sites. */
export const SiteCommandType = {
  CREATE: 'sites.create',
} as const;

/** The site a command creates or refers to. */
export function siteSubject(id: string): CommandSubject {
  return { entity: Entity.SITE, id };
}
