import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { defaultJobOptions, QUEUES } from '../queues/queues.constants.js';
import type { EmailJobData } from './email.types.js';

/** Enfileira e-mails para envio assíncrono com retries via Resend. */
@Injectable()
export class NotificationsService {
	constructor(
		@InjectQueue(QUEUES.NOTIFICATIONS)
		private readonly queue: Queue,
	) {}

	async enqueueEmail(data: EmailJobData, jobId?: string): Promise<void> {
		await this.queue.add('send-email', data, {
			...defaultJobOptions,
			...(jobId ? { jobId } : {}),
		});
	}
}
