import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { NotificationType } from '../generated/prisma/enums.js';
import type { Prisma } from '../generated/prisma/client.js';
import { getRequestId } from '../common/request-context.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { defaultJobOptions, QUEUES } from '../queues/queues.constants.js';
import type { EmailJobData } from './email.types.js';
import type { ListNotificationsQuery } from './notifications.schemas.js';

export interface CreateNotificationInput {
	type: NotificationType;
	title: string;
	body: string;
	link?: string | null;
	organizationId?: string | null;
}

/**
 * Email assíncrono via Resend (fila BullMQ) e notificações in-app (tabela
 * `Notification`). As in-app são fan-out por utilizador: cada membro tem a
 * sua linha e o seu próprio `readAt`.
 */
@Injectable()
export class NotificationsService {
	constructor(
		private readonly prisma: PrismaService,
		@InjectQueue(QUEUES.NOTIFICATIONS)
		private readonly queue: Queue,
	) {}

	async enqueueEmail(data: EmailJobData, jobId?: string): Promise<void> {
		// Propaga o X-Request-Id do request corrente para o worker, sem
		// sobrescrever um requestId já definido pelo chamador.
		const requestId = data.requestId ?? getRequestId() ?? undefined;
		const payload: EmailJobData = requestId
			? { ...data, requestId }
			: data;
		await this.queue.add('send-email', payload, {
			...defaultJobOptions,
			...(jobId ? { jobId } : {}),
		});
	}

	async createForUser(userId: string, input: CreateNotificationInput) {
		return this.prisma.notification.create({
			data: {
				userId,
				organizationId: input.organizationId ?? null,
				type: input.type,
				title: input.title,
				body: input.body,
				link: input.link ?? null,
			},
		});
	}

	/**
	 * Cria uma notificação por membro ativo da organização. Organizações
	 * inexistentes/apagadas não geram linhas (devolve 0).
	 */
	async createForOrganizationMembers(
		organizationId: string,
		input: Omit<CreateNotificationInput, 'organizationId'>,
	): Promise<{ created: number }> {
		const organization = await this.prisma.organization.findFirst({
			where: { id: organizationId, deletedAt: null },
			select: { id: true },
		});
		if (!organization) return { created: 0 };

		const members = await this.prisma.member.findMany({
			where: { organizationId, user: { deletedAt: null } },
			select: { userId: true },
		});
		const userIds = [...new Set(members.map((member) => member.userId))];
		if (userIds.length === 0) return { created: 0 };

		const result = await this.prisma.notification.createMany({
			data: userIds.map((userId) => ({
				userId,
				organizationId,
				type: input.type,
				title: input.title,
				body: input.body,
				link: input.link ?? null,
			})),
		});
		return { created: result.count };
	}

	async listForUser(userId: string, query: ListNotificationsQuery) {
		const where: Prisma.NotificationWhereInput = {
			userId,
			...(query.unreadOnly === 'true' ? { readAt: null } : {}),
			...(query.type ? { type: query.type } : {}),
		};
		const [items, total, unreadCount] = await Promise.all([
			this.prisma.notification.findMany({
				where,
				orderBy: { createdAt: 'desc' },
				skip: (query.page - 1) * query.pageSize,
				take: query.pageSize,
			}),
			this.prisma.notification.count({ where }),
			this.prisma.notification.count({
				where: { userId, readAt: null },
			}),
		]);
		return {
			items,
			total,
			page: query.page,
			pageSize: query.pageSize,
			unreadCount,
		};
	}

	async unreadCount(userId: string): Promise<{ unreadCount: number }> {
		const unreadCount = await this.prisma.notification.count({
			where: { userId, readAt: null },
		});
		return { unreadCount };
	}

	async markRead(userId: string, notificationId: string) {
		await this.prisma.notification.updateMany({
			where: { id: notificationId, userId, readAt: null },
			data: { readAt: new Date() },
		});
		const notification = await this.prisma.notification.findFirst({
			where: { id: notificationId, userId },
		});
		if (!notification) {
			throw new NotFoundException('Notificação não encontrada');
		}
		return notification;
	}

	async markAllRead(userId: string): Promise<{ updated: number }> {
		const result = await this.prisma.notification.updateMany({
			where: { userId, readAt: null },
			data: { readAt: new Date() },
		});
		return { updated: result.count };
	}
}
