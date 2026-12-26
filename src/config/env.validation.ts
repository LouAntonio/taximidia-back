import { z } from 'zod';

export const envSchema = z.object({
	PORT: z.coerce.number().int().positive().default(3000),
	// Timezone obrigatório em todo o projecto (API, logs, crons, Postgres, Caddy).
	TZ: z.literal('Africa/Luanda').default('Africa/Luanda'),
	DATABASE_URL: z.url({ protocol: /^postgresql$/ }),
	REDIS_PASSWORD: z.string().min(1).default('taximidia'),
	REDIS_URL: z.string().default('redis://:taximidia@localhost:6379'),
	BETTER_AUTH_SECRET: z.string().min(32),
	BETTER_AUTH_URL: z.url(),
	TRUSTED_ORIGINS: z.string().optional(),
	GOOGLE_CLIENT_ID: z.string().optional(),
	GOOGLE_CLIENT_SECRET: z.string().optional(),
	RESEND_API_KEY: z.string().optional(),
	MAIL_FROM: z.string().default('no-reply@taximidia.ao'),
	OBSERVE_APP_KEY: z.string().optional(),
	OBSERVE_APP_SECRET: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
	const result = envSchema.safeParse(config);
	if (!result.success) {
		throw new Error(
			`Invalid environment variables:\n${z.prettifyError(result.error)}`,
		);
	}
	return result.data;
}
