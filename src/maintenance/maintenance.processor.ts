import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Job, Queue } from 'bullmq';
import { requestIdStorage } from '../common/request-context.js';
import type { Env } from '../config/env.validation.js';
import { QUEUES } from '../queues/queues.constants.js';
import { MaintenanceService } from './maintenance.service.js';

/**
 * Limpeza periódica: sessões/verificações/convites expirados e
 * notificações antigas.
 */
@Injectable()
@Processor(QUEUES.MIDNIGHT_CLEANUP, { concurrency: 1 })
export class MaintenanceCleanupProcessor
	extends WorkerHost
	implements OnModuleInit
{
	private readonly logger = new Logger(MaintenanceCleanupProcessor.name);

	constructor(
		private readonly maintenance: MaintenanceService,
		private readonly config: ConfigService<Env, true>,
		@InjectQueue(QUEUES.MIDNIGHT_CLEANUP)
		private readonly queue: Queue,
	) {
		super();
	}

	async onModuleInit(): Promise<void> {
		const pattern = this.config
			.get('MAINTENANCE_CLEANUP_CRON', { infer: true })
			.trim();
		if (!pattern) {
			this.logger.log(
				'Scheduler midnight-cleanup desligado (cron vazio)',
			);
			return;
		}
		try {
			await this.queue.upsertJobScheduler(
				'midnight-cleanup-daily',
				{ pattern, tz: 'Africa/Luanda' },
				{
					name: 'cleanup',
					data: {},
					opts: {
						attempts: 2,
						backoff: { type: 'exponential', delay: 5000 },
					},
				},
			);
			// Passagem imediata no arranque: apanha lixo acumulado.
			await this.queue.add(
				'cleanup',
				{},
				{ jobId: 'midnight-cleanup-startup' },
			);
		} catch (error) {
			this.logger.error(
				`Falha a registar scheduler midnight-cleanup: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}

	async process(job: Job): Promise<void> {
		const run = async () => {
			const summary = await this.maintenance.runCleanup(new Date());
			this.logger.log(
				`Maintenance cleanup concluído: ${JSON.stringify(summary)}`,
			);
		};
		const data = job.data as
			{ requestId?: string; correlationId?: string } | undefined;
		const requestId = data?.requestId ?? data?.correlationId;
		if (requestId) {
			await requestIdStorage.run(requestId, run);
			return;
		}
		await run();
	}
}
