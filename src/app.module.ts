import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { createObserveModule } from '@nestjs/observe';
import { ScheduleModule } from '@nestjs/schedule';
import { LoggerModule } from 'nestjs-pino';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { BetterAuthModule } from './auth/auth.module.js';
import { CommonModule } from './common/common.module.js';
import { validateEnv } from './config/env.validation.js';
import { GeoModule } from './geo/geo.module.js';
import { HealthModule } from './health/health.module.js';
import { createLoggerParams } from './logging/logger.config.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { REDIS } from './redis/redis.constants.js';
import { RedisModule } from './redis/redis.module.js';
import { QueuesModule } from './queues/queues.module.js';
import { ThrottlingModule } from './throttling/throttling.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
	imports: [
		ConfigModule.forRoot({
			isGlobal: true,
			validate: validateEnv,
		}),
		ObserveModule.forRoot({
			appKey: process.env.OBSERVE_APP_KEY ?? '',
			appSecret: process.env.OBSERVE_APP_SECRET ?? '',
			serviceId: 'taximidia',
			enabled: Boolean(process.env.OBSERVE_APP_KEY),
			http: { ignore: ['/health', '/ready'] },
		}),
		LoggerModule.forRoot(createLoggerParams()),
		BullModule.forRootAsync({
			imports: [RedisModule],
			inject: [REDIS],
			useFactory: (redis: import('ioredis').default) => ({
				connection: redis,
			}),
		}),
		RedisModule,
		PrismaModule,
		ScheduleModule.forRoot(),
		CommonModule,
		GeoModule,
		BetterAuthModule,
		QueuesModule,
		// Depois do BetterAuthModule para o tracker ver request.user.
		ThrottlingModule,
		HealthModule,
	],
	controllers: [AppController],
	providers: [AppService],
})
export class AppModule {}
