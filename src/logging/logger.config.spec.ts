import { createLoggerParams } from './logger.config.js';

function customProps(req: unknown): Record<string, unknown> {
	const { pinoHttp } = createLoggerParams();
	const fn = (pinoHttp as { customProps?: unknown } | undefined)
		?.customProps as
		((req: unknown, res: unknown) => Record<string, unknown>) | undefined;
	if (!fn) throw new Error('pinoHttp.customProps não configurado');
	return fn(req, {});
}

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
