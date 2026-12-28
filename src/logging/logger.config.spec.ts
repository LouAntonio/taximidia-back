import pino from 'pino';
import { Writable } from 'node:stream';
import { createLoggerParams } from './logger.config.js';

function customProps(req: unknown): Record<string, unknown> {
	const { pinoHttp } = createLoggerParams();
	const fn = (pinoHttp as { customProps?: unknown } | undefined)
		?.customProps as
		((req: unknown, res: unknown) => Record<string, unknown>) | undefined;
	if (!fn) throw new Error('pinoHttp.customProps não configurado');
	return fn(req, {});
}

describe('createLoggerParams redact', () => {
	it('redacta segredos aninhados em req.body e profile.fleetPayout', async () => {
		const { pinoHttp } = createLoggerParams();
		const redact = (pinoHttp as any).redact as {
			paths: string[];
			censor: string;
		};
		let output = '';
		const destination = new Writable({
			write(chunk, _encoding, callback) {
				output += chunk.toString();
				callback();
			},
		});
		const logger = pino({ level: 'info', redact }, destination);
		logger.info({
			req: {
				body: {
					password: 'segredo-1',
					newPassword: 'segredo-2',
					currentPassword: 'segredo-3',
				},
			},
			profile: { fleetPayout: { payoutAccountNumber: 'AO06-CONTA' } },
			body: { payoutAccountNumber: 'AO06-OUTRA' },
		});
		await new Promise((resolve) => setImmediate(resolve));
		const line = JSON.parse(output.trim().split('\n')[0]);
		expect(serializedNotContains(line, 'segredo-1')).toBe(true);
		expect(serializedNotContains(line, 'segredo-2')).toBe(true);
		expect(serializedNotContains(line, 'segredo-3')).toBe(true);
		expect(serializedNotContains(line, 'AO06-CONTA')).toBe(true);
		expect(serializedNotContains(line, 'AO06-OUTRA')).toBe(true);
		expect(line.req.body.password).toBe('[REDACTED]');
	});

	function serializedNotContains(value: unknown, secret: string): boolean {
		return !JSON.stringify(value).includes(secret);
	}
});

describe('createLoggerParams customProps', () => {
	it('não lança em request anónimo sem user/session', () => {
		expect(() => customProps({})).not.toThrow();
		expect(customProps({})).toEqual({
			userId: null,
			sessionId: null,
			activeOrganizationId: null,
			userRole: null,
		});
	});

	it('não lança com user/session explicitamente undefined', () => {
		expect(customProps({ user: undefined, session: undefined })).toEqual({
			userId: null,
			sessionId: null,
			activeOrganizationId: null,
			userRole: null,
		});
	});

	it('extrai contexto de req.user e sessão direta', () => {
		expect(
			customProps({
				user: { id: 'user-1', role: 'ADMIN' },
				session: { id: 'session-1', activeOrganizationId: 'org-1' },
			}),
		).toEqual({
			userId: 'user-1',
			sessionId: 'session-1',
			activeOrganizationId: 'org-1',
			userRole: 'ADMIN',
		});
	});

	it('extrai contexto do wrapper UserSession (session.session)', () => {
		expect(
			customProps({
				session: {
					user: { id: 'user-2', role: 'USER' },
					session: { id: 'session-2', activeOrganizationId: 'org-2' },
				},
			}),
		).toEqual({
			userId: 'user-2',
			sessionId: 'session-2',
			activeOrganizationId: 'org-2',
			userRole: 'USER',
		});
	});
});
