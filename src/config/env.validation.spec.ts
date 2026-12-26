import { validateEnv } from './env.validation.js';

const base = {
	DATABASE_URL:
		'postgresql://taximidia:taximidia@localhost:5432/taximidia?schema=public',
	BETTER_AUTH_SECRET: 'local-dev-secret-with-at-least-32-chars',
	BETTER_AUTH_URL: 'http://localhost:3000',
};

describe('validateEnv', () => {
	it('aplica Africa/Luanda, Redis e Resend por omissão', () => {
		const env = validateEnv(base);
		expect(env.TZ).toBe('Africa/Luanda');
		expect(env.REDIS_URL).toBe('redis://:taximidia@localhost:6379');
		expect(env.REDIS_PASSWORD).toBe('taximidia');
		expect(env.RESEND_API_KEY).toBeUndefined();
		expect(env.MAIL_FROM).toBe('no-reply@taximidia.pt');
	});

	it('rejeita timezone diferente de Africa/Luanda', () => {
		expect(() => validateEnv({ ...base, TZ: 'UTC' })).toThrow(
			/Invalid environment variables/,
		);
	});

	it('aceita REDIS_URL e RESEND_API_KEY', () => {
		const env = validateEnv({
			...base,
			TZ: 'Africa/Luanda',
			REDIS_URL: 'redis://redis:6379',
			RESEND_API_KEY: 're_test_key',
		});
		expect(env.REDIS_URL).toBe('redis://redis:6379');
		expect(env.RESEND_API_KEY).toBe('re_test_key');
	});
});
