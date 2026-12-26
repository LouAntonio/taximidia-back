import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { QUEUES, defaultJobOptions } from '../queues/queues.constants.js';
import { QueuesModule } from '../queues/queues.module.js';
import { MediaController } from './media.controller.js';
import { MediaTranscoder } from './media-transcoder.js';
import { MediaTranscodeProcessor } from './media-transcode.processor.js';
import { MediaService } from './media.service.js';
import { R2StorageService } from './r2.storage.js';

@Module({
	imports: [
		AuditModule,
		QueuesModule,
		BullModule.registerQueue({
			name: QUEUES.MEDIA_TRANSCODE,
			defaultJobOptions,
		}),
	],
	controllers: [MediaController],
	providers: [
		R2StorageService,
		MediaService,
		MediaTranscoder,
		MediaTranscodeProcessor,
	],
	exports: [MediaService, R2StorageService],
})
export class MediaModule {}
