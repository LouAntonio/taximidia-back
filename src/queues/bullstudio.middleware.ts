import type { AuthService } from '@thallesp/nestjs-better-auth';
import type { NextFunction, Request, Response } from 'express';

/** Protege o Bull Studio com a RBAC global do Better Auth (apenas ADMIN). */
export function bullStudioAuthMiddleware(authService: AuthService) {
	return async function (
		req: Request,
		res: Response,
		next: NextFunction,
	): Promise<void> {
		const headers = new Headers();
		for (const [name, value] of Object.entries(req.headers)) {
			if (Array.isArray(value)) {
				for (const item of value) headers.append(name, item);
			} else if (value !== undefined) {
				headers.set(name, value);
			}
		}

		try {
			const session = await authService.api.getSession({ headers });
			if (!session) {
				res.status(401).json({
					statusCode: 401,
					message: 'Unauthorized',
				});
				return;
			}
			const role = (session.user as { role?: string | string[] }).role;
			const roles = Array.isArray(role) ? role : [role];
			if (!roles.includes('ADMIN')) {
				res.status(403).json({ statusCode: 403, message: 'Forbidden' });
				return;
			}
			next();
		} catch (error) {
			next(error);
		}
	};
}
