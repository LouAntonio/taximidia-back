import { v7 as uuidv7 } from 'uuid';

/** UUIDv7 (RFC 9562) ordenável por tempo, gerado sempre no backend. */
export function generateUuidV7(): string {
	return uuidv7();
}
