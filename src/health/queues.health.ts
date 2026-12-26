import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import type { Queue } from 'bullmq';
import { DOMAIN_QUEUES, QUEUES } from '../queues/queues.constants.js';

@Injectable()
export class QueuesHealthIndicator {
	constructor(
		private readonly healthIndicatorService: HealthIndicatorService,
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
		@InjectQueue(QUEUES.NOTIFICATIONS)
		private readonly notifications: Queue,
	) {}

	async isReady(key: string) {
		const indicator = this.healthIndicatorService.check(key);
		const queues: Record<
			(typeof DOMAIN_QUEUES)[number] | 'notifications',
			Queue
		> = {
			[QUEUES.MEDIA_TRANSCODE]: this.mediaTranscode,
			[QUEUES.MEDIA_CLEANUP]: this.mediaCleanup,
			[QUEUES.HUIDU_DISPATCH]: this.huiduDispatch,
			[QUEUES.FLEET_HEALTH]: this.fleetHealth,
			[QUEUES.MIDNIGHT_CLEANUP]: this.midnightCleanup,
			[QUEUES.NOTIFICATIONS]: this.notifications,
		};
		try {
			await Promise.all(
				Object.values(queues).map((queue) => queue.waitUntilReady()),
			);
			return indicator.up({ queues: Object.keys(queues) });
		} catch (error) {
			return indicator.down({ message: (error as Error).message });
		}
	}
}
