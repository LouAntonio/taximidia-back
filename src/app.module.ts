import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { createObserveModule } from '@nestjs/observe';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { validateEnv } from './config/env.validation.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { GeoModule } from './geo/geo.module.js';
import { BetterAuthModule } from './auth/auth.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
	imports: [
		ConfigModule.forRoot({
			isGlobal: true,
			validate: validateEnv,
		}),
		ObserveModule.forRoot({
			appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
			appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
			serviceId: 'taximidia',
		}),
		PrismaModule,
		GeoModule,
		BetterAuthModule,
	],
	controllers: [AppController],
	providers: [AppService],
})
export class AppModule {}
