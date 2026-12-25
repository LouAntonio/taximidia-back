import type { NextFunction, Request, Response } from 'express';
import { getRequestId } from './request-context.js';
import { RequestIdMiddleware } from './request-id.middleware.js';

describe('RequestIdMiddleware', () => {
	const middleware = new RequestIdMiddleware();

	function setup(headers: Record<string, string> = {}, id?: unknown) {
		const req = { headers, id } as unknown as Request;
		const setHeader = jest.fn();
		const res = { setHeader } as unknown as Response;
		let captured: string | null = null;
		const nextFn = jest.fn(() => {
			captured = getRequestId();
		});
		return {
			req,
			res,
			next: nextFn as unknown as NextFunction,
			setHeader,
			nextFn,
			captured: () => captured,
		};
	}

	it('reutiliza o X-Request-Id recebido e propaga-o no AsyncLocalStorage', () => {
		const { req, res, next, setHeader, captured } = setup({
			'x-request-id': 'req-123',
		});
		middleware.use(req, res, next);
		expect((req as Request & { id: unknown }).id).toBe('req-123');
		expect(setHeader).toHaveBeenCalledWith('X-Request-Id', 'req-123');
		expect(captured()).toBe('req-123');
	});

	it('reutiliza o id gerado pelo pino-http', () => {
		const { req, res, next, setHeader } = setup(
			{},
			'019a0000-0000-7000-8000-000000000001',
		);
		middleware.use(req, res, next);
		expect(setHeader).toHaveBeenCalledWith(
			'X-Request-Id',
			'019a0000-0000-7000-8000-000000000001',
		);
	});

	it('gera um UUIDv7 quando não há id', () => {
		const { req, res, next, setHeader } = setup();
		middleware.use(req, res, next);
		const id = (req as Request & { id: string }).id;
		expect(id).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
		);
		expect(setHeader).toHaveBeenCalledWith('X-Request-Id', id);
	});
});
