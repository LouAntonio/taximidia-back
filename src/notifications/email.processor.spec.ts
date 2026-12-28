import { getRequestId } from '../common/request-context.js';
import { EmailProcessor } from './email.processor.js';
import { ResendService } from './resend.service.js';

describe('EmailProcessor', () => {
	let processor: EmailProcessor;
	let resend: { send: jest.Mock };
	let requestIdDuringSend: string | null;

	beforeEach(() => {
		requestIdDuringSend = null;
		resend = {
			send: jest.fn(async () => {
				requestIdDuringSend = getRequestId();
				return 'email-id-1';
			}),
		};
		processor = new EmailProcessor(
			resend as unknown as ResendService,
		);
	});

	it('processa send-email e restaura o requestId do job', async () => {
		const job = {
			name: 'send-email',
			data: {
				to: 'a@b.ao',
				subject: 'Olá',
				text: 'Texto',
				html: '<p>Texto</p>',
				requestId: 'req-email-9',
			},
		} as never;

		await processor.process(job);

		expect(resend.send).toHaveBeenCalledWith(
			expect.objectContaining({ to: 'a@b.ao' }),
		);
		expect(requestIdDuringSend).toBe('req-email-9');
	});

	it('ignora jobs com outro nome', async () => {
		await processor.process({ name: 'outro-job', data: {} } as never);
		expect(resend.send).not.toHaveBeenCalled();
	});
});
