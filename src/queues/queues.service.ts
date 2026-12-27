import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { JobsOptions, Queue } from 'bullmq';
import { getRequestId } from '../common/request-context.js';
import {
	DOMAIN_QUEUES,
	defaultJobOptions,
	type DomainQueueName,
	QUEUES,
} from './queues.constants.js';

/** Produtor de jobs para as filas de domínio; os workers chegam com cada módulo. */
@Injectable()
export class QueuesService {
	constructor(
		@InjectQueue(QUEUES.MEDIA_TRANSCODE)
		private readonly mediaTranscode: Queue,
		@InjectQueue(QUEUES.MEDIA_CLEANUP)
		private readonly mediaCleanup: Queue,
		@InjectQueue(QUEUES.HUIDU_DISPATCH)
		private readonly huiduDispatch: Queue,
		@InjectQueue(QUEUES.FLEET_HEALTH)
		private readonly fleetHealth: Queue,
		@InjectQueue(QUEUES.MIDNIGHT_CLEANUP)
		private readonly midnightCleanup: Queue,
	) {}

	private getQueue(queueName: DomainQueueName): Queue {
		switch (queueName) {
			case QUEUES.MEDIA_TRANSCODE:
				return this.mediaTranscode;
			case QUEUES.MEDIA_CLEANUP:
				return this.mediaCleanup;
			case QUEUES.HUIDU_DISPATCH:
				return this.huiduDispatch;
			case QUEUES.FLEET_HEALTH:
				return this.fleetHealth;
			case QUEUES.MIDNIGHT_CLEANUP:
				return this.midnightCleanup;
		}
	}

	async enqueue<T>(
		queueName: (typeof DOMAIN_QUEUES)[number],
		jobName: string,
		data: T,
		options: JobsOptions = {},
	): Promise<void> {
		const requestId = getRequestId();
		const payload =
			requestId &&
			data !== null &&
			typeof data === 'object' &&
			!Array.isArray(data) &&
			!('requestId' in data)
				? { ...(data as Record<string, unknown>), requestId }
				: data;
		await this.getQueue(queueName).add(jobName, payload, {
			...defaultJobOptions,
			...options,
		});
	}
}
