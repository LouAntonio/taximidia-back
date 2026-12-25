import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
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
		await this.resend.send(job.data);
	}
}
