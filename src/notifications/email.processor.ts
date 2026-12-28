import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { requestIdStorage } from '../common/request-context.js';
import { QUEUES } from '../queues/queues.constants.js';
import type { EmailJobData } from './email.types.js';
import { ResendService } from './resend.service.js';

@Processor(QUEUES.NOTIFICATIONS)
export class EmailProcessor extends WorkerHost {
	constructor(private readonly resend: ResendService) {
		super();
	}

	async process(job: Job<EmailJobData>): Promise<void> {
		if (job.name !== 'send-email') {
			return;
		}
		const run = () => this.resend.send(job.data);
		// Restaura o X-Request-Id do request originário para logs/audit.
		const requestId = job.data.requestId;
		if (requestId) {
			await requestIdStorage.run(requestId, run);
			return;
		}
		await run();
	}
}
