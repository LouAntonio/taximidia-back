import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { BullBoardModule } from '@bull-board/nestjs';
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { defaultJobOptions, QUEUES } from '../queues/queues.constants.js';
import { EmailProcessor } from './email.processor.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { ResendService } from './resend.service.js';

@Module({
	imports: [
		BullModule.registerQueue({
			name: QUEUES.NOTIFICATIONS,
			defaultJobOptions,
		}),
		BullBoardModule.forFeature({
			name: QUEUES.NOTIFICATIONS,
			adapter: BullMQAdapter,
		}),
	],
	controllers: [NotificationsController],
	providers: [ResendService, NotificationsService, EmailProcessor],
	exports: [ResendService, NotificationsService],
})
export class NotificationsModule {}
