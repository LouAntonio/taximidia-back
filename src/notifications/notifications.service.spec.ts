import { NotFoundException } from '@nestjs/common';
import { requestIdStorage } from '../common/request-context.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QUEUES } from '../queues/queues.constants.js';
import { NotificationsService } from './notifications.service.js';

describe('NotificationsService', () => {
	let service: NotificationsService;
	let prisma: {
		notification: Record<string, jest.Mock>;
		organization: Record<string, jest.Mock>;
		member: Record<string, jest.Mock>;
	};
	let queue: { add: jest.Mock };

	beforeEach(() => {
		prisma = {
			notification: {
				create: jest.fn().mockResolvedValue({ id: 'n1' }),
				createMany: jest.fn().mockResolvedValue({ count: 2 }),
				findMany: jest.fn().mockResolvedValue([]),
				findFirst: jest.fn().mockResolvedValue({ id: 'n1' }),
				count: jest.fn().mockResolvedValue(0),
				updateMany: jest.fn().mockResolvedValue({ count: 1 }),
			},
			organization: {
				findFirst: jest.fn().mockResolvedValue({ id: 'org-1' }),
			},
			member: {
				findMany: jest
					.fn()
					.mockResolvedValue([
						{ userId: 'u1' },
						{ userId: 'u1' },
						{ userId: 'u2' },
					]),
			},
		};
		queue = { add: jest.fn().mockResolvedValue(undefined) };
		service = new NotificationsService(
			prisma as unknown as PrismaService,
			queue as never,
		);
	});

	it('filtra não lidas e tipo na listagem e pagina correctamente', async () => {
		prisma.notification.count.mockResolvedValue(7);
		const result = await service.listForUser('u1', {
			page: 2,
			pageSize: 10,
			unreadOnly: 'true',
			type: 'PAYMENT',
		});
		expect(prisma.notification.findMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: {
					userId: 'u1',
					readAt: null,
					type: 'PAYMENT',
				},
				skip: 10,
				take: 10,
			}),
		);
		expect(result).toEqual(
			expect.objectContaining({ total: 7, page: 2, pageSize: 10 }),
		);
	});

	it('markRead falha se a notificação não pertencer ao utilizador', async () => {
		prisma.notification.findFirst.mockResolvedValue(null);
		await expect(service.markRead('u1', 'n-other')).rejects.toBeInstanceOf(
			NotFoundException,
		);
	});

	it('createForOrganizationMembers deduplica membros por utilizador', async () => {
		const result = await service.createForOrganizationMembers('org-1', {
			type: 'SYSTEM',
			title: 'Aviso',
			body: 'Texto',
		});
		expect(result).toEqual({ created: 2 });
		expect(prisma.notification.createMany).toHaveBeenCalledWith({
			data: [
				expect.objectContaining({
					userId: 'u1',
					organizationId: 'org-1',
				}),
				expect.objectContaining({
					userId: 'u2',
					organizationId: 'org-1',
				}),
			],
		});
	});

	it('organização apagada não gera notificações', async () => {
		prisma.organization.findFirst.mockResolvedValue(null);
		const result = await service.createForOrganizationMembers('org-x', {
			type: 'SYSTEM',
			title: 'Aviso',
			body: 'Texto',
		});
		expect(result).toEqual({ created: 0 });
		expect(prisma.notification.createMany).not.toHaveBeenCalled();
	});

	it('enqueueEmail enfileira na fila notifications com jobId opcional', async () => {
		await service.enqueueEmail(
			{ to: 'a@b.ao', subject: 'S', text: 'T', html: '<p>T</p>' },
			'job-1',
		);
		expect(queue.add).toHaveBeenCalledWith(
			'send-email',
			expect.objectContaining({ to: 'a@b.ao' }),
			expect.objectContaining({ jobId: 'job-1', attempts: 3 }),
		);
		expect(QUEUES.NOTIFICATIONS).toBe('notifications');
	});

	it('enqueueEmail injeta o X-Request-Id do contexto quando ausente', async () => {
		await requestIdStorage.run('req-origem-1', () =>
			service.enqueueEmail({
				to: 'a@b.ao',
				subject: 'S',
				text: 'T',
				html: '<p>T</p>',
			}),
		);
		expect(queue.add).toHaveBeenCalledWith(
			'send-email',
			expect.objectContaining({ requestId: 'req-origem-1' }),
			expect.anything(),
		);
	});

	it('enqueueEmail não sobrescreve um requestId explícito do payload', async () => {
		await requestIdStorage.run('req-contexto', () =>
			service.enqueueEmail({
				to: 'a@b.ao',
				subject: 'S',
				text: 'T',
				html: '<p>T</p>',
				requestId: 'req-explicito',
			}),
		);
		expect(queue.add).toHaveBeenCalledWith(
			'send-email',
			expect.objectContaining({ requestId: 'req-explicito' }),
			expect.anything(),
		);
	});
});
