import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { QUEUES, defaultJobOptions } from '../queues/queues.constants.js';
import { SettingsModule } from '../settings/settings.module.js';
import { QueuesModule } from '../queues/queues.module.js';
import { MediaCleanupProcessor } from './media-cleanup.processor.js';
import { MediaController } from './media.controller.js';
import { MediaTranscoder } from './media-transcoder.js';
import { MediaTranscodeProcessor } from './media-transcode.processor.js';
import { MediaService } from './media.service.js';
import { R2StorageService } from './r2.storage.js';

@Module({
	imports: [
		AuditModule,
		SettingsModule,
		NotificationsModule,
		QueuesModule,
		BullModule.registerQueue(
			{
				name: QUEUES.MEDIA_TRANSCODE,
				defaultJobOptions,
			},
			{
				name: QUEUES.MEDIA_CLEANUP,
				defaultJobOptions,
			},
		),
	],
	controllers: [MediaController],
	providers: [
		R2StorageService,
		MediaService,
		MediaTranscoder,
		MediaTranscodeProcessor,
		MediaCleanupProcessor,
	],
	exports: [MediaService, R2StorageService],
})
export class MediaModule {}
