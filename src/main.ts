import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module';

async function bootstrap() {
	const app = await NestFactory.create(AppModule, {
		instrument: ObserveInstrument,
	});
	const trustedOrigins = (process.env.TRUSTED_ORIGINS ?? '')
		.split(',')
		.map((origin) => origin.trim())
		.filter(Boolean);
	if (trustedOrigins.length > 0) {
		app.enableCors({ origin: trustedOrigins, credentials: true });
	}
	await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
