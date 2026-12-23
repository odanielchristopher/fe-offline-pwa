import type { Page } from '@playwright/test';

/** Technician the scenarios sign in as, from database.json. */
export const TECHNICIAN_ID = 't1';

/** IndexedDB collection with the commands of {@link TECHNICIAN_ID}. */
export const COMMAND_COLLECTION = `commands:${TECHNICIAN_ID}`;

/**
 * Signs the technician in before the app loads, as a returning session does.
 * The sign-in screen itself is covered by the Inspections scenario.
 */
export async function signInBeforeLoad(page: Page): Promise<void> {
  await page.addInitScript((id) => {
    localStorage.setItem('offline-pwa/technician', id);
  }, TECHNICIAN_ID);
}
