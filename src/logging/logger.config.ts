import type { Request, Response } from 'express';
import type { Params } from 'nestjs-pino';
import { generateUuidV7 } from '../common/ids.js';
import { luandaIsoTimestamp } from '../common/time.js';

/** Variáveis de ambiente de logging (validadas por env.validation.ts). */
export const LOG_LEVEL = process.env.LOG_LEVEL ?? 'info';

const isDev = process.env.NODE_ENV !== 'production';

export function createLoggerParams(): Params<Request, Response> {
	// Nível: 'all' em dev (captura tudo), 'error' em prod (apenas erros críticos).
	const level = isDev ? 'all' : LOG_LEVEL;

	// Gera ID de request se não houver header X-Request-Id.
	const genReqId = (req: Request) => {
		const header = req.headers['x-request-id'];
		const incoming = Array.isArray(header) ? header[0] : header;
		const value =
			(typeof incoming === 'string' && incoming.trim()) ||
			(typeof req.id === 'string' && req.id.trim()) ||
			(typeof req.id === 'number' && String(req.id)) ||
			generateUuidV7();
		req.id = value;
		return value;
	};

	// Contexto: userId, sessionId, activeOrganizationId, userRole.
	const customProps = (req: Request) => {
		const user: any = (req as any).user;
		const session: any =
			(req as any).session || (req as any).request?.session;

		return {
			userId: user?.id ?? null,
			sessionId: session?.id ?? null,
			activeOrganizationId:
				(user as any).activeOrganizationId ??
				(session as any).activeOrganizationId ??
				null,
			userRole: user?.role ?? (session as any)?.user?.role ?? null,
		};
	};

	return {
		pinoHttp: {
			level,
			genReqId,
			customProps,
			timestamp: () => `,"time":"${luandaIsoTimestamp()}"`,

			redact: {
				paths: [
					'req.headers.authorization',
					'req.headers.cookie',
					'res.headers["set-cookie"]',
					'*.password',
					'*.passwordHash',
					'*.newPassword',
					'*.currentPassword',
					'*.accessToken',
					'*.refreshToken',
					'*.apiKey',
					'*.secretKey',
					'*.payoutAccountNumber',
					'*.taxId',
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
				ignore: (req: Request) =>
					['/health', '/ready', '/favicon.ico'].includes(req.url),
			},
		},
	};
}
