import { createBullMqQueueAdapter } from '@bullstudio/bullmq-adapter';
import { bullstudio } from '@bullstudio/express';
import { getQueueToken } from '@nestjs/bullmq';
import { BullModule } from '@nestjs/bullmq';
import { Module, OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost, ModuleRef } from '@nestjs/core';
import { AuthService } from '@thallesp/nestjs-better-auth';
import type { Queue } from 'bullmq';
import type { Application } from 'express';
import { BetterAuthModule } from '../auth/auth.module.js';
import { bullStudioAuthMiddleware } from './bullstudio.middleware.js';
import {
	DOMAIN_QUEUES,
	defaultJobOptions,
	QUEUES,
} from './queues.constants.js';
import { QueuesService } from './queues.service.js';

const DASHBOARD_QUEUES = [...DOMAIN_QUEUES, QUEUES.NOTIFICATIONS] as const;

@Module({
	imports: [
		BetterAuthModule,
		BullModule.registerQueue(
			...DOMAIN_QUEUES.map((name) => ({
				name,
				defaultJobOptions,
			})),
		),
	],
	providers: [QueuesService],
	exports: [BullModule, QueuesService],
})
export class QueuesModule implements OnModuleInit {
	constructor(
		private readonly httpAdapterHost: HttpAdapterHost,
		private readonly authService: AuthService,
		private readonly moduleRef: ModuleRef,
	) {}

	onModuleInit() {
		const app =
			this.httpAdapterHost.httpAdapter.getInstance() as Application;

		const queues = DASHBOARD_QUEUES.flatMap((name) => {
			try {
				const queue = this.moduleRef.get<Queue>(getQueueToken(name), {
					strict: false,
				});
				return [
					createBullMqQueueAdapter(queue, { key: name, label: name }),
				];
			} catch {
				return [];
			}
		});

		app.use('/admin/queues', bullStudioAuthMiddleware(this.authService));
		app.use(
			'/admin/queues',
			bullstudio({
				queues,
				basePath: '/admin/queues',
				documentIdentity: { title: 'TáxiMídia Filas' },
				dashboardIdentity: { title: 'TáxiMídia Filas' },
				protection: { type: 'disabled' },
			}),
		);
	}
}
