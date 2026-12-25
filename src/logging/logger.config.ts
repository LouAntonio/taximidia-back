import type { Request, Response } from 'express';
import type { Params } from 'nestjs-pino';
import { generateUuidV7 } from '../common/ids.js';
import { luandaIsoTimestamp } from '../common/time.js';

/** Logs JSON estruturados com X-Request-Id e timestamps de Luanda. */
export function createLoggerParams(): Params<Request, Response> {
	return {
		pinoHttp: {
			level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
			genReqId: (req) => {
				const header = req.headers['x-request-id'];
				const incoming = Array.isArray(header) ? header[0] : header;
				const value =
					(typeof incoming === 'string' && incoming.trim()) ||
					(typeof req.id === 'string' && req.id.trim()) ||
					(typeof req.id === 'number' && String(req.id)) ||
					generateUuidV7();
				req.id = value;
				return value;
			},
			timestamp: () => `,"time":"${luandaIsoTimestamp()}"`,
			redact: {
				paths: [
					'req.headers.authorization',
					'req.headers.cookie',
					'res.headers["set-cookie"]',
					'*.password',
					'*.token',
					'*.secret',
				],
				censor: '[REDACTED]',
			},
			autoLogging: {
				ignore: (req) => req.url === '/health' || req.url === '/ready',
			},
		},
	};
}
