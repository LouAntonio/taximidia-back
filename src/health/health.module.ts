import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { DOMAIN_QUEUES, QUEUES } from '../queues/queues.constants.js';
import { HealthController } from './health.controller.js';
import { QueuesHealthIndicator } from './queues.health.js';
import { RedisHealthIndicator } from './redis.health.js';

@Module({
	imports: [
		TerminusModule.forRoot({ gracefulShutdownTimeoutMs: 1000 }),
		BullModule.registerQueue(...DOMAIN_QUEUES.map((name) => ({ name })), {
			name: QUEUES.NOTIFICATIONS,
		}),
	],
	controllers: [HealthController],
	providers: [RedisHealthIndicator, QueuesHealthIndicator],
})
export class HealthModule {}
