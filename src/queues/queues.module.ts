import { createBullMqQueueAdapter } from '@bullstudio/bullmq-adapter';
import { bullstudio } from '@bullstudio/express';
import { getQueueToken } from '@nestjs/bullmq';
import { BullModule } from '@nestjs/bullmq';
import { Logger, Module, OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost, ModuleRef } from '@nestjs/core';
import { AuthService } from '@thallesp/nestjs-better-auth';
import type { Queue } from 'bullmq';
import type { Application, NextFunction, Request, Response } from 'express';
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
	private readonly logger = new Logger(QueuesModule.name);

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
		const resolvedKeys = queues.map((queue) => queue.key);
		const missingKeys = DASHBOARD_QUEUES.filter(
			(name) => !resolvedKeys.includes(name),
		);
		this.logger.log(
			`BullStudio montado em /admin/queues com ${queues.length} fila(s): ${resolvedKeys.join(', ') || 'nenhuma'}`,
		);
		if (missingKeys.length > 0) {
			this.logger.warn(
				`BullStudio sem filas resolvidas: ${missingKeys.join(', ')}`,
			);
		}

		// O BullStudio injecta a config runtime num <script> inline
		// (window.__BULLSTUDIO__). O CSP global (helmet, script-src 'self')
		// bloqueia esse script, o cliente fica sem basePath e chama
		// /api/trpc na raiz (404 -> "disconnected"). Substituir apenas nesta rota.
		app.use(
			'/admin/queues',
			(_req: Request, res: Response, next: NextFunction) => {
				res.setHeader(
					'Content-Security-Policy',
					[
						"default-src 'self'",
						"script-src 'self' 'unsafe-inline'",
						"style-src 'self' https: 'unsafe-inline'",
						"img-src 'self' data: blob:",
						"font-src 'self' https: data:",
						"connect-src 'self'",
						"object-src 'none'",
						"base-uri 'self'",
						"form-action 'self'",
						"frame-ancestors 'none'",
					].join('; '),
				);
				next();
			},
		);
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
