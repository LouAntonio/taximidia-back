import { StandardSchemaValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule, ObserveInstrument } from './app.module.js';
import { LUANDA_TIME_ZONE } from './common/time.js';
import type { Env } from './config/env.validation.js';

async function bootstrap() {
	// Garante Africa/Luanda mesmo quando TZ não foi exportado antes do arranque.
	process.env.TZ ??= LUANDA_TIME_ZONE;

	const app = await NestFactory.create(AppModule, {
		instrument: ObserveInstrument,
		bufferLogs: true,
	});
	app.useLogger(app.get(Logger));
	app.use(helmet());
	(app.getHttpAdapter().getInstance() as import('express').Express).set(
		'trust proxy',
		1,
	);

	const config = app.get(ConfigService<Env, true>);
	const trustedOrigins = (
		config.get('TRUSTED_ORIGINS', { infer: true }) ?? ''
	)
		.split(',')
		.map((origin: string) => origin.trim())
		.filter(Boolean);
	if (trustedOrigins.length > 0) {
		app.enableCors({ origin: trustedOrigins, credentials: true });
	}

	app.useGlobalPipes(new StandardSchemaValidationPipe());
	app.enableShutdownHooks();

	const server = app.getHttpServer() as import('node:http').Server;
	server.keepAliveTimeout = 65_000;
	server.headersTimeout = 66_000;

	// Swagger/OpenAPI documentation
	const docConfig = new DocumentBuilder()
		.setTitle('TaxiMidia API')
		.setDescription(
			'API do backend TaxiMidia - NestJS com Better Auth. Rotas protegidas exigem sessão: usa o botão Authorize com o token Bearer devolvido no sign-in (header set-auth-token). /, /health e /ready são públicos.',
		)
		.setVersion('1.0.0')
		.addTag('health', 'Health check endpoints')
		.addTag('users', 'Endpoints de usuário (self-service)')
		.addTag('admin/users', 'Endpoints de administração de usuários')
		.addTag('organizations', 'Endpoints de organização')
		.addTag(
			'admin/organizations',
			'Endpoints de administração de organizações',
		)
		.addTag('media', 'Endpoints de mídia/upload')
		.addTag('fleet', 'Endpoints da frota')
		.addTag('auth', 'Autenticação (Better Auth)')
		.addTag('throttling', 'Rate limiting')
		.addTag('queues', 'Fila BullMQ')
		.addTag('zones', 'Zones')
		.addTag('geo', 'Geo')
		.addTag('audit', 'Audit')
		.addTag('common', 'Comum')
		.addBearerAuth(
			{
				type: 'http',
				scheme: 'bearer',
				bearerFormat: 'JWT',
				description:
					'Token de sessão Better Auth (header set-auth-token na resposta de sign-in)',
			},
			'bearer',
		);

	// Swagger UI (/docs) não é exposta em produção por omissão: apenas
	// fora de produção, ou quando SWAGGER_ENABLED=true for explícito.
	const swaggerEnabled =
		config.get('SWAGGER_ENABLED', { infer: true }) ??
		process.env.NODE_ENV !== 'production';
	if (swaggerEnabled) {
		const document = SwaggerModule.createDocument(app, docConfig.build());
		SwaggerModule.setup('docs', app, document, {
			swaggerOptions: { persistAuthorization: true },
		});
	}

	await app.listen(config.get('PORT', { infer: true }), '0.0.0.0');
}
void bootstrap();
