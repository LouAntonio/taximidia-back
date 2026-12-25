import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './src/generated/prisma/client.js';
import { createAuth } from './src/auth/auth.js';
import type { Env } from './src/config/env.validation.js';

// Usado apenas pela CLI `auth generate` para inspecionar o schema do Better Auth.
export const auth = createAuth(
	new PrismaClient({
		adapter: new PrismaPg({
			connectionString:
				process.env['DATABASE_URL'] ??
				'postgresql://localhost:5432/taximidia',
		}),
	}),
	{
		get: <K extends keyof Env>(key: K): Env[K] => {
			const value = process.env[key];
			if (key === 'BETTER_AUTH_SECRET') {
				return (value ??
					'dev-only-secret-with-at-least-32-chars') as Env[K];
			}
			if (key === 'BETTER_AUTH_URL') {
				return (value ?? 'http://localhost:3000') as Env[K];
			}
			return value as Env[K];
		},
	} as never,
);

export default auth;
