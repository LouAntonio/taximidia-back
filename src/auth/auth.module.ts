import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import type { Env } from '../config/env.validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { createAuth } from './auth.js';

@Module({
	imports: [
		AuthModule.forRootAsync({
			isGlobal: true,
			inject: [PrismaService, ConfigService],
			useFactory: (
				prisma: PrismaService,
				config: ConfigService<Env, true>,
			) => ({
				auth: createAuth(prisma, config),
				bodyParser: {
					json: { limit: '2mb' },
					urlencoded: { limit: '2mb' },
				},
			}),
		}),
	],
})
export class BetterAuthModule {}
