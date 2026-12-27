import { requestIdStorage } from '../common/request-context.js';
import { QUEUES } from './queues.constants.js';
import { QueuesService } from './queues.service.js';

describe('QueuesService', () => {
	let service: QueuesService;
	let queues: Array<{ add: jest.Mock }>;

	beforeEach(() => {
		queues = Array.from({ length: 5 }, () => ({
			add: jest.fn().mockResolvedValue(undefined),
		}));
		service = new QueuesService(
			queues[0] as never,
			queues[1] as never,
			queues[2] as never,
			queues[3] as never,
			queues[4] as never,
		);
	});

	it('injecta o requestId do contexto nos dados do job', async () => {
		await requestIdStorage.run('req-9', () =>
			service.enqueue(QUEUES.MEDIA_TRANSCODE, 'transcode', {
				creativeId: 'c1',
				correlationId: 'corr-1',
			}),
		);
		expect(queues[0].add).toHaveBeenCalledWith(
			'transcode',
			expect.objectContaining({ creativeId: 'c1', requestId: 'req-9' }),
			expect.objectContaining({ attempts: 3 }),
		);
	});

	it('não sobrescreve requestId explícito e ignora dados não-objecto', async () => {
		await requestIdStorage.run('req-9', () =>
			service.enqueue(QUEUES.FLEET_HEALTH, 'ping', {
				requestId: 'manual',
			}),
		);
		expect(queues[3].add.mock.calls[0][1]).toEqual({ requestId: 'manual' });

		await requestIdStorage.run('req-9', () =>
			service.enqueue(QUEUES.MIDNIGHT_CLEANUP, 'run', 'texto'),
		);
		expect(queues[4].add.mock.calls[0][1]).toBe('texto');
	});

	it('sem contexto enfileira os dados sem alterações', async () => {
		await service.enqueue(QUEUES.HUIDU_DISPATCH, 'send', { id: 1 });
		expect(queues[2].add.mock.calls[0][1]).toEqual({ id: 1 });
	});
});
