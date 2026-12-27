import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { createObserveModule } from '@nestjs/observe';
import { ScheduleModule } from '@nestjs/schedule';
import { LoggerModule } from 'nestjs-pino';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuditModule } from './audit/audit.module.js';
import { BetterAuthModule } from './auth/auth.module.js';
import { CommonModule } from './common/common.module.js';
import { FleetModule } from './fleet/fleet.module.js';
import { type Env, validateEnv } from './config/env.validation.js';
import { GeoModule } from './geo/geo.module.js';
import { HealthModule } from './health/health.module.js';
import { RedisModule } from './redis/redis.module.js';
import { createLoggerParams } from './logging/logger.config.js';
import { MediaModule } from './media/media.module.js';
import { OrganizationsModule } from './organizations/organizations.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { QueuesModule } from './queues/queues.module.js';
import { SwaggerConfigModule } from './swagger.module.js';
import { ThrottlingModule } from './throttling/throttling.module.js';
import { UsersModule } from './users/users.module.js';
import { ZonesModule } from './zones/zones.module.js';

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
		// Logging: nível + props de contexto + redaction.
		// O pino-http level/props vêm de createLoggerParams().
		// A rotação de arquivos pode ser configurada via variáveis de ambiente
		// PIPELINE ou PIPE_DOMAIN do pino, ou através do LOG_FILE_PATH.
		LoggerModule.forRoot({
			pinoHttp: createLoggerParams().pinoHttp,
		}),
		BullModule.forRootAsync({
			inject: [ConfigService],
			useFactory: (config: ConfigService<Env, true>) => ({
				connection: { url: config.get('REDIS_URL', { infer: true }) },
			}),
		}),
		RedisModule,
		PrismaModule,
		ScheduleModule.forRoot(),
		CommonModule,
		AuditModule,
		GeoModule,
		ZonesModule,
		FleetModule,
		MediaModule,
		BetterAuthModule,
		UsersModule,
		OrganizationsModule,
		QueuesModule,
		// Depois do BetterAuthModule para o tracker ver request.user.
		ThrottlingModule,
		HealthModule,
		SwaggerConfigModule,
	],
	controllers: [AppController],
	providers: [AppService],
})
export class AppModule {}
