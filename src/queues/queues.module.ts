import { BullBoardModule } from '@bull-board/nestjs';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AuthService } from '@thallesp/nestjs-better-auth';
import { BetterAuthModule } from '../auth/auth.module.js';
import { bullBoardAuthMiddleware } from './bull-board.middleware.js';
import { DOMAIN_QUEUES, defaultJobOptions } from './queues.constants.js';
import { QueuesService } from './queues.service.js';

@Module({
	imports: [
		BullModule.registerQueue(
			...DOMAIN_QUEUES.map((name) => ({
				name,
				defaultJobOptions,
			})),
		),
		BullBoardModule.forRootAsync({
			imports: [BetterAuthModule],
			inject: [AuthService],
			useFactory: (authService: AuthService) => ({
				route: '/admin/queues',
				adapter: ExpressAdapter,
				middleware: bullBoardAuthMiddleware(authService),
				boardOptions: { uiConfig: { boardTitle: 'TaxiMidia — Filas' } },
			}),
		}),
		BullBoardModule.forFeature(
			...DOMAIN_QUEUES.map((name) => ({ name, adapter: BullMQAdapter })),
		),
	],
	providers: [QueuesService],
	exports: [BullModule, QueuesService],
})
export class QueuesModule {}
