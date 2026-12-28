import type { AuthService } from '@thallesp/nestjs-better-auth';
import type { NextFunction, Request, Response } from 'express';
import { bullStudioAuthMiddleware } from './bullstudio.middleware.js';

describe('bullStudioAuthMiddleware', () => {
	function setup() {
		const req = {
			headers: { cookie: 'better-auth.session_token=abc' },
		} as Request;
		const status = jest.fn().mockReturnThis();
		const json = jest.fn();
		const res = { status, json } as unknown as Response;
		const next = jest.fn();
		return { req, res, next: next as NextFunction, status, nextFn: next };
	}

	function authWithRole(role?: string | string[]) {
		return {
			api: {
				getSession: jest
					.fn()
					.mockResolvedValue(
						role === undefined
							? null
							: { user: { role }, session: {} },
					),
			},
		} as unknown as AuthService;
	}

	it('recusa sem sessão com 401', async () => {
		const { req, res, next, status, nextFn } = setup();
		await bullStudioAuthMiddleware(authWithRole())(req, res, next);
		expect(status).toHaveBeenCalledWith(401);
		expect(nextFn).not.toHaveBeenCalled();
	});

	it('recusa papel não ADMIN com 403', async () => {
		const { req, res, next, status, nextFn } = setup();
		await bullStudioAuthMiddleware(authWithRole('FLEET_MANAGER'))(
			req,
			res,
			next,
		);
		expect(status).toHaveBeenCalledWith(403);
		expect(nextFn).not.toHaveBeenCalled();
	});

	it('permite ADMIN', async () => {
		const { req, res, next, status, nextFn } = setup();
		await bullStudioAuthMiddleware(authWithRole('ADMIN'))(req, res, next);
		expect(nextFn).toHaveBeenCalledTimes(1);
		expect(status).not.toHaveBeenCalled();
	});
});
