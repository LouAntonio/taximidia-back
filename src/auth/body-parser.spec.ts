import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { BetterAuthModule } from './auth.module.js';

@Module({
	providers: [
		{
			provide: NotificationsService,
			useValue: { enqueueEmail: jest.fn() },
		},
	],
	exports: [NotificationsService],
})
class StubNotificationsModule {}

@Global()
@Module({
	providers: [{ provide: PrismaService, useValue: {} }],
	exports: [PrismaService],
})
class StubPrismaModule {}

describe('Better Auth bodyParser (1.4)', () => {
	let app: import('@nestjs/common').INestApplication<App>;

	beforeAll(async () => {
		const moduleRef = await Test.createTestingModule({
			imports: [
				ConfigModule.forRoot({
					isGlobal: true,
					ignoreEnvFile: true,
					load: [
						() => ({
							DATABASE_URL:
								'postgresql://taximidia:taximidia@localhost:5432/taximidia?schema=public',
							BETTER_AUTH_SECRET:
								'local-dev-secret-with-at-least-32-chars',
							BETTER_AUTH_URL: 'http://localhost:3000',
							TRUSTED_ORIGINS: 'http://localhost:3000',
						}),
					],
				}),
				StubPrismaModule,
				BetterAuthModule,
			],
		})
			.overrideModule(NotificationsModule)
			.useModule(StubNotificationsModule)
			.compile();

		app = moduleRef.createNestApplication();
		await app.init();
	});

	afterAll(async () => {
		await app?.close();
	});

	it('lê o corpo JSON em /api/auth/sign-up/email sem conflito com o parser do Express', async () => {
		const response = await request(app.getHttpServer())
			.post('/api/auth/sign-up/email')
			.send({})
			.set('Content-Type', 'application/json');

		// Sem conflito de stream o Better Auth valida o schema e responde 400
		// com os campos em falta; um stream já consumido daria 500.
		expect(response.status).toBe(400);
		expect(JSON.stringify(response.body)).toMatch(/email|password/i);
	});

	it('aceita o corpo JSON em /api/auth/sign-in/email sem erro de stream', async () => {
		const response = await request(app.getHttpServer())
			.post('/api/auth/sign-in/email')
			.send({ email: 'admin@taximidia.ao', password: 'wrong-password' })
			.set('Content-Type', 'application/json');

		expect(JSON.stringify(response.body)).not.toMatch(
			/Body is unusable|stream already read/i,
		);
	});
});
