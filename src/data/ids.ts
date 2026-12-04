import type { Id } from './schema';

/** A new random id for a stored row. */
export const newId = (): Id => globalThis.crypto.randomUUID();
