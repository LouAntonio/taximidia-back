import { AsyncLocalStorage } from 'node:async_hooks';

/** Propaga o X-Request-Id por todo o request (logs, filas BullMQ e AuditLog). */
export const requestIdStorage = new AsyncLocalStorage<string>();

export function getRequestId(): string | null {
	return requestIdStorage.getStore() ?? null;
}
