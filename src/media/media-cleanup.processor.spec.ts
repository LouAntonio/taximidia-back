import type { ConfigService } from '@nestjs/config';
import type { Queue } from 'bullmq';
import { getRequestId } from '../common/request-context.js';
import type { Env } from '../config/env.validation.js';
import { MediaCleanupProcessor } from './media-cleanup.processor.js';
import type { MediaService } from './media.service.js';

describe('MediaCleanupProcessor', () => {
	let media: { runCleanup: jest.Mock };
	let config: { get: jest.Mock };
	let queue: { upsertJobScheduler: jest.Mock; add: jest.Mock };
	let processor: MediaCleanupProcessor;
	let requestIdDuringCleanup: string | null;

	beforeEach(() => {
		requestIdDuringCleanup = null;
		media = {
			runCleanup: jest.fn(async () => {
				requestIdDuringCleanup = getRequestId();
				return {
					pendingDeleted: 1,
					staleRequeued: 0,
					failedRawDeleted: 0,
					readyRawDeleted: 0,
					orphanDeleted: 0,
					purged: 0,
					destroyFailures: 0,
				};
			}),
		};
		config = { get: jest.fn().mockReturnValue('0 * * * *') };
		queue = {
			upsertJobScheduler: jest.fn().mockResolvedValue(undefined),
			add: jest.fn().mockResolvedValue(undefined),
		};
		processor = new MediaCleanupProcessor(
			media as unknown as MediaService,
			config as unknown as ConfigService<Env, true>,
			queue as unknown as Queue,
		);
	});

	it('regista o scheduler horário em Africa/Luanda e a passagem de arranque', async () => {
		await processor.onModuleInit();

		expect(queue.upsertJobScheduler).toHaveBeenCalledWith(
			'media-cleanup-hourly',
			{ pattern: '0 * * * *', tz: 'Africa/Luanda' },
			expect.objectContaining({
				name: 'cleanup',
				data: {},
			}),
		);
		expect(queue.add).toHaveBeenCalledWith(
			'cleanup',
			{},
			{ jobId: 'media-cleanup-startup' },
		);
	});

	it('não regista scheduler quando o cron está vazio', async () => {
		config.get.mockReturnValue('   ');
		await processor.onModuleInit();
		expect(queue.upsertJobScheduler).not.toHaveBeenCalled();
		expect(queue.add).not.toHaveBeenCalled();
	});

	it('process chama runCleanup restaurando o requestId do job manual', async () => {
		await processor.process({
			id: 'job-1',
			name: 'cleanup',
			data: { requestId: 'req-cleanup-7' },
		} as never);

		expect(media.runCleanup).toHaveBeenCalledWith(null);
		expect(requestIdDuringCleanup).toBe('req-cleanup-7');
	});
});
