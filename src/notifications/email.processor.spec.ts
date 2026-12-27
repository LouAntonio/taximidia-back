// eslint-disable-import
import { NotificationsService } from './notifications.service.js';

describe('NotificationsService email (unit)', () => {
	let service: NotificationsService;

	beforeEach(() => {
		jest.clearAllMocks();
		service = new NotificationsService(
			{ prisma: { notification: { findFirst: jest.fn() } } } as any,
			{ add: jest.fn() } as any,
		);
	});

	it('deve enfileirar email sem erro', () => {
		expect(() =>
			service['enqueueEmail']({
				to: 'test@test.com',
				subject: 'Test',
				text: 'Test',
				html: '<p>Test</p>',
			} as any),
		).not.toThrow();
	});
});
