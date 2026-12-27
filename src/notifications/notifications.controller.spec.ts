import type { UserSession } from '@thallesp/nestjs-better-auth';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';

const USER_ID = 'u1';

describe('NotificationsController', () => {
	let controller: NotificationsController;
	let service: {
		listForUser: jest.Mock;
		unreadCount: jest.Mock;
		markRead: jest.Mock;
		markAllRead: jest.Mock;
	};
	const session = {
		user: { id: USER_ID },
	} as unknown as UserSession;

	beforeEach(() => {
		service = {
			listForUser: jest.fn().mockResolvedValue({ items: [], total: 0 }),
			unreadCount: jest.fn().mockResolvedValue({ unreadCount: 2 }),
			markRead: jest.fn().mockResolvedValue({}),
			markAllRead: jest.fn().mockResolvedValue({ updated: 3 }),
		};
		controller = new NotificationsController(
			service as unknown as NotificationsService,
		);
	});

	it('lista notificações do utilizador da sessão com a query validada', async () => {
		const query = { page: 1, pageSize: 20 };
		const result = await controller.list(query, session);
		expect(service.listForUser).toHaveBeenCalledWith(USER_ID, query);
		expect(result).toEqual(
			expect.objectContaining({
				statusCode: 200,
				success: true,
				message: 'Notificações listadas',
			}),
		);
	});

	it('devolve a contagem de não lidas da sessão', async () => {
		const result = await controller.unreadCount(session);
		expect(service.unreadCount).toHaveBeenCalledWith(USER_ID);
		expect(result.data).toEqual({ unreadCount: 2 });
	});

	it('marca uma notificação como lida pelo id do parâmetro', async () => {
		const id = '019a0000-0000-7000-8000-000000000021';
		const result = await controller.markRead({ id }, session);
		expect(service.markRead).toHaveBeenCalledWith(USER_ID, id);
		expect(result.data).toEqual({ id });
	});

	it('marca todas como lidas e devolve o total actualizado', async () => {
		const result = await controller.markAllRead(session);
		expect(service.markAllRead).toHaveBeenCalledWith(USER_ID);
		expect(result.data).toEqual({ updated: 3 });
	});
});
