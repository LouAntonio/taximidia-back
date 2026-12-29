import { z } from 'zod';

export const envSchema = z.object({
	// Nível de logging Pino (lido por logger.config.ts; validado aqui no arranque).
	LOG_LEVEL: z
		.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
		.optional(),
	// Swagger UI em /docs: por omissão apenas fora de produção; `true` força em prod.
	SWAGGER_ENABLED: z
		.enum(['true', 'false'])
		.transform((value) => value === 'true')
		.optional(),
	PORT: z.coerce.number().int().positive().default(3000),
	// Timezone obrigatório em todo o projecto (API, logs, crons, Postgres, Caddy).
	TZ: z.literal('Africa/Luanda').default('Africa/Luanda'),
	DATABASE_URL: z.url({ protocol: /^postgresql$/ }),
	REDIS_PASSWORD: z.string().min(1).default('taximidia'),
	REDIS_URL: z.string().default('redis://:taximidia@localhost:6379'),
	BETTER_AUTH_SECRET: z.string().min(32),
	BETTER_AUTH_URL: z.url(),
	PUBLIC_SITE_URL: z.url().optional(),
	TRUSTED_ORIGINS: z.string().optional(),
	GOOGLE_CLIENT_ID: z.string().optional(),
	GOOGLE_CLIENT_SECRET: z.string().optional(),
	RESEND_API_KEY: z.string().optional(),
	MAIL_FROM: z.string().default('no-reply@taximidia.ao'),
	// Cloudflare R2 (S3-compatible); sem credenciais o módulo Media devolve 503.
	R2_ACCOUNT_ID: z.string().optional(),
	R2_ACCESS_KEY_ID: z.string().optional(),
	R2_SECRET_ACCESS_KEY: z.string().optional(),
	R2_RAW_BUCKET: z.string().default('raw-uploads'),
	R2_READY_BUCKET: z.string().default('ready-media'),
	R2_ENDPOINT: z.url().optional(),
	R2_PUBLIC_BASE_URL: z.url().optional(),
	R2_PRESIGN_EXPIRES_IN: z.coerce.number().int().positive().default(900),
	// Limpeza automática de media (órfãos, pendentes, retenção).
	MEDIA_PENDING_TTL_HOURS: z.coerce.number().int().positive().default(24),
	MEDIA_PROCESSING_STALE_MINUTES: z.coerce
		.number()
		.int()
		.positive()
		.default(30),
	MEDIA_FAILED_RAW_TTL_DAYS: z.coerce.number().int().positive().default(7),
	MEDIA_RAW_RETENTION_DAYS: z.coerce.number().int().positive().default(15),
	MEDIA_DELETED_RETENTION_DAYS: z.coerce
		.number()
		.int()
		.positive()
		.default(30),
	MEDIA_ORPHAN_GRACE_HOURS: z.coerce.number().int().positive().default(24),
	MEDIA_CLEANUP_CRON: z.string().default('0 * * * *'),
	// Limpeza (sessões/verificações/convites/notificações). Cron Luanda; vazio desliga.
	MAINTENANCE_CLEANUP_CRON: z.string().default('0 0 * * *'),
	NOTIFICATION_READ_RETENTION_DAYS: z.coerce
		.number()
		.int()
		.min(1)
		.default(90),
	NOTIFICATION_UNREAD_RETENTION_DAYS: z.coerce
		.number()
		.int()
		.min(1)
		.default(180),
	GPS_POSITION_RETENTION_DAYS: z.coerce.number().int().min(1).default(90),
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
