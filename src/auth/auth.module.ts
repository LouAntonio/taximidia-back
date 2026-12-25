import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import type { Env } from '../config/env.validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { createAuth } from './auth.js';

@Module({
	imports: [
		NotificationsModule,
		AuthModule.forRootAsync({
			isGlobal: true,
			imports: [NotificationsModule],
			inject: [PrismaService, ConfigService, NotificationsService],
			useFactory: (
				prisma: PrismaService,
				config: ConfigService<Env, true>,
				notifications: NotificationsService,
			) => ({
				auth: createAuth(prisma, config, notifications),
				bodyParser: {
					json: { limit: '2mb' },
					urlencoded: { limit: '2mb' },
				},
			}),
		}),
	],
})
export class BetterAuthModule {}
