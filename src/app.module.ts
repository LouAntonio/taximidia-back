import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { createObserveModule } from '@nestjs/observe';
import { LoggerModule } from 'nestjs-pino';
import { AppController } from './app.controller';
import { AuditModule } from './audit/audit.module.js';
import { BetterAuthModule } from './auth/auth.module.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { CommonModule } from './common/common.module.js';
import { FleetModule } from './fleet/fleet.module.js';
import { type Env, validateEnv } from './config/env.validation.js';
import { GeoModule } from './geo/geo.module.js';
import { HealthModule } from './health/health.module.js';
import { RedisModule } from './redis/redis.module.js';
import { createLoggerParams } from './logging/logger.config.js';
import { MediaModule } from './media/media.module.js';
import { MaintenanceModule } from './maintenance/maintenance.module.js';
import { OrganizationsModule } from './organizations/organizations.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { QueuesModule } from './queues/queues.module.js';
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
		// forRootAsync: lê as credenciais já validadas pelo ConfigModule,
		// nunca `process.env` antes de o `.env` ser carregado.
		ObserveModule.forRootAsync({
			inject: [ConfigService],
			useFactory: (config: ConfigService<Env, true>) => {
				const appKey =
					config.get('OBSERVE_APP_KEY', { infer: true }) ?? '';
				return {
					appKey,
					appSecret:
						config.get('OBSERVE_APP_SECRET', { infer: true }) ?? '',
					serviceId: 'taximidia',
					enabled: Boolean(appKey),
					http: { ignore: ['/health', '/ready'] },
				};
			},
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
		// Sem ScheduleModule: o único agendamento é o Job Scheduler do
		// BullMQ (media-cleanup). Reintroduzir só com um @Cron real.
		CommonModule,
		AuditModule,
		SettingsModule,
		DashboardModule,
		GeoModule,
		ZonesModule,
		FleetModule,
		MediaModule,
		MaintenanceModule,
		BetterAuthModule,
		UsersModule,
		OrganizationsModule,
		QueuesModule,
		// Depois do BetterAuthModule para o tracker ver request.user.
		ThrottlingModule,
		HealthModule,
	],
	controllers: [AppController],
})
export class AppModule {}
