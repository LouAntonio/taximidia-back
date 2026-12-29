import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { defaultJobOptions, QUEUES } from '../queues/queues.constants.js';
import { SettingsModule } from '../settings/settings.module.js';
import { MaintenanceCleanupProcessor } from './maintenance.processor.js';
import { MaintenanceService } from './maintenance.service.js';

@Module({
	imports: [
		SettingsModule,
		BullModule.registerQueue({
			name: QUEUES.MIDNIGHT_CLEANUP,
			defaultJobOptions,
		}),
	],
	providers: [MaintenanceService, MaintenanceCleanupProcessor],
	exports: [MaintenanceService],
})
export class MaintenanceModule {}
