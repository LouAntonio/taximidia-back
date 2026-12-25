import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { generateUuidV7 } from './ids.js';
import { requestIdStorage } from './request-context.js';

/** Garante um X-Request-Id por request, reutilizando o gerado pelo pino-http. */
@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
	use(req: Request, res: Response, next: NextFunction): void {
		const withId = req as Request & { id?: string | number };
		const header = req.headers['x-request-id'];
		const incoming = Array.isArray(header) ? header[0] : header;
		const requestId =
			incoming?.trim() ||
			(withId.id ? String(withId.id) : '') ||
			generateUuidV7();

		withId.id = requestId;
		res.setHeader('X-Request-Id', requestId);
		requestIdStorage.run(requestId, next);
	}
}
