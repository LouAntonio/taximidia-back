import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Job, Queue } from 'bullmq';
import { requestIdStorage } from '../common/request-context.js';
import type { Env } from '../config/env.validation.js';
import { QUEUES } from '../queues/queues.constants.js';
import { MediaService } from './media.service.js';

/**
 * Limpeza periódica de media: pendentes expirados, PROCESSING parado,
 * raw retido, órfãos R2 sem linha e purge de tombstones antigos.
 */
@Injectable()
@Processor(QUEUES.MEDIA_CLEANUP, { concurrency: 1 })
export class MediaCleanupProcessor extends WorkerHost implements OnModuleInit {
	private readonly logger = new Logger(MediaCleanupProcessor.name);

	constructor(
		private readonly media: MediaService,
		private readonly config: ConfigService<Env, true>,
		@InjectQueue(QUEUES.MEDIA_CLEANUP)
		private readonly queue: Queue,
	) {
		super();
	}

	async onModuleInit(): Promise<void> {
		const pattern = this.config
			.get('MEDIA_CLEANUP_CRON', { infer: true })
			.trim();
		if (!pattern) {
			this.logger.log('Scheduler media-cleanup desligado (cron vazio)');
			return;
		}
		try {
			await this.queue.upsertJobScheduler(
				'media-cleanup-hourly',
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
			// Passagem imediata no arranque: apanha órfãos de uma queda anterior.
			await this.queue.add(
				'cleanup',
				{},
				{ jobId: 'media-cleanup-startup' },
			);
		} catch (error) {
			this.logger.error(
				`Falha a registar scheduler media-cleanup: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}

	async process(job: Job): Promise<void> {
		const run = async () => {
			const summary = await this.media.runCleanup(null);
			this.logger.log(
				`Media cleanup concluído: ${JSON.stringify(summary)}`,
			);
		};
		// Jobs manuais (POST /media/cleanup) trazem requestId/correlationId;
		// o scheduler horário não tem request associado.
		const data = job.data as
			| { requestId?: string; correlationId?: string }
			| undefined;
		const requestId = data?.requestId ?? data?.correlationId;
		if (requestId) {
			await requestIdStorage.run(requestId, run);
			return;
		}
		await run();
	}
}
