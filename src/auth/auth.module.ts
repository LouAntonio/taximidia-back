import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import { AuditModule } from '../audit/audit.module.js';
import { AuditService } from '../audit/audit.service.js';
import type { Env } from '../config/env.validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { createAuth } from './auth.js';

@Module({
	imports: [
		NotificationsModule,
		AuditModule,
		AuthModule.forRootAsync({
			isGlobal: true,
			imports: [NotificationsModule, AuditModule],
			inject: [
				PrismaService,
				ConfigService,
				NotificationsService,
				AuditService,
			],
			useFactory: (
				prisma: PrismaService,
				config: ConfigService<Env, true>,
				notifications: NotificationsService,
				audit: AuditService,
			) => ({
				auth: createAuth(prisma, config, notifications, audit),
				bodyParser: {
					json: { limit: '2mb' },
					urlencoded: { limit: '2mb' },
				},
			}),
		}),
	],
})
export class BetterAuthModule {}
