import { StandardSchemaValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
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
		.map((origin) => origin.trim())
		.filter(Boolean);
	if (trustedOrigins.length > 0) {
		app.enableCors({ origin: trustedOrigins, credentials: true });
	}

	app.useGlobalPipes(new StandardSchemaValidationPipe());
	app.enableShutdownHooks();

	const server = app.getHttpServer() as import('node:http').Server;
	server.keepAliveTimeout = 65_000;
	server.headersTimeout = 66_000;

	await app.listen(config.get('PORT', { infer: true }), '0.0.0.0');
}
void bootstrap();
