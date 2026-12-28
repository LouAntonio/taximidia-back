import type { Request, Response } from 'express';
import type { Params } from 'nestjs-pino';
import { generateUuidV7 } from '../common/ids.js';
import { luandaIsoTimestamp } from '../common/time.js';

/** Variáveis de ambiente de logging (validadas por env.validation.ts). */
export const LOG_LEVEL = process.env.LOG_LEVEL ?? 'info';

const isDev = process.env.NODE_ENV !== 'production';

export function createLoggerParams(): Params<Request, Response> {
	// Nível: 'debug' em dev (captura tudo), LOG_LEVEL em prod (padrão 'info').
	const level = isDev ? 'debug' : LOG_LEVEL;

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
	// Requests anónimos ainda não têm user/session anexados pelo Better Auth:
	// o logger nunca pode lançar, por isso todos os acessos usam `?.`.
	const customProps = (req: Request) => {
		const user: any = (req as any).user;
		const session: any =
			(req as any).session || (req as any).request?.session;

		return {
			userId: user?.id ?? session?.user?.id ?? null,
			sessionId: session?.id ?? session?.session?.id ?? null,
			activeOrganizationId:
				user?.activeOrganizationId ??
				session?.activeOrganizationId ??
				session?.session?.activeOrganizationId ??
				null,
			userRole: user?.role ?? session?.user?.role ?? null,
		};
	};

	return {
		pinoHttp: {
			level,
			genReqId,
			customProps,
			timestamp: () => `,"time":"${luandaIsoTimestamp()}"`,

			redact: {
				// `*` do fast-redact cobre um único segmento: são precisos
				// caminhos explícitos para corpos aninhados (`req.body.*`) e
				// payloads objecto (`*.*.<campo>`), além do nível único `*.<campo>`.
				paths: [
					'req.headers.authorization',
					'req.headers["x-api-key"]',
					'req.headers.cookie',
					'res.headers["set-cookie"]',
					'req.body.password',
					'req.body.passwordHash',
					'req.body.currentPassword',
					'req.body.newPassword',
					'req.body.accessToken',
					'req.body.refreshToken',
					'req.body.apiKey',
					'req.body.secretKey',
					'req.body.token',
					'req.body.secret',
					'req.body.payoutAccountNumber',
					'req.body.taxId',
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
					'*.token',
					'*.secret',
					'*.*.password',
					'*.*.passwordHash',
					'*.*.newPassword',
					'*.*.currentPassword',
					'*.*.accessToken',
					'*.*.refreshToken',
					'*.*.apiKey',
					'*.*.secretKey',
					'*.*.payoutAccountNumber',
					'*.*.taxId',
					'*.*.token',
					'*.*.*.password',
					'*.*.*.payoutAccountNumber',
					'*.*.*.taxId',
					'profile.fleetPayout.payoutAccountNumber',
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
