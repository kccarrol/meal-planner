export type PersistenceState = 'persisted' | 'not-persisted' | 'unsupported';

/**
 * Asks the browser not to evict our data (important on iOS, PLAN §9).
 * Installed home-screen apps are usually granted this automatically.
 */
export async function requestPersistentStorage(
  storage: Pick<StorageManager, 'persist' | 'persisted'> | undefined = globalThis.navigator?.storage
): Promise<PersistenceState> {
  if (!storage?.persist || !storage.persisted) return 'unsupported';
  if (await storage.persisted()) return 'persisted';
  return (await storage.persist()) ? 'persisted' : 'not-persisted';
}

export async function getPersistenceState(
  storage: Pick<StorageManager, 'persisted'> | undefined = globalThis.navigator?.storage
): Promise<PersistenceState> {
  if (!storage?.persisted) return 'unsupported';
  return (await storage.persisted()) ? 'persisted' : 'not-persisted';
}
