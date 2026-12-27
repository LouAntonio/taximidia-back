import { AuthUser } from '../auth/auth.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { formatResponse } from '../common/response.util.js';
import {
	listNotificationsQuerySchema,
	notificationIdParamSchema,
} from './notifications.schemas.js';
import { NotificationsService } from './notifications.service.js';
import { Controller, Get, Patch, Post, Query, Param } from '@nestjs/common';

@Controller('users/me/notifications')
export class NotificationsController {
	constructor(private readonly notifications: NotificationsService) {}

	@Get()
	async list(
		@AuthUser('id') userId: string,
		@Query('page', new ZodValidationPipe(listNotificationsQuerySchema))
		query: {
			page?: number;
			pageSize?: number;
			unreadOnly?: 'true' | 'false';
			type?: string;
		},
	) {
		const result = await this.notifications.listForUser(
			userId,
			query as any,
		);
		return formatResponse(200, true, result, 'Notificações listadas');
	}

	@Get('unread-count')
	async unreadCount(@AuthUser('id') userId: string) {
		const result = await this.notifications.unreadCount(userId);
		return formatResponse(200, true, result, 'Contagem de não lidas');
	}

	@Patch(':id/read')
	async markRead(
		@AuthUser('id') userId: string,
		@Param('id', new ZodValidationPipe(notificationIdParamSchema))
		param: { id: string },
	) {
		await this.notifications.markRead(userId, param.id);
		return formatResponse(
			200,
			true,
			{ id: param.id },
			'Notificação marcada como lida',
		);
	}

	@Post('read-all')
	async markAllRead(@AuthUser('id') userId: string) {
		const result = await this.notifications.markAllRead(userId);
		return formatResponse(
			200,
			true,
			{ updated: result.updated },
			'Todas as notificações lidas',
		);
	}
}
