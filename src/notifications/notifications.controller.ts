import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
	Controller,
	Get,
	HttpCode,
	HttpStatus,
	Param,
	Patch,
	Post,
	Query,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { formatResponse } from '../common/response.util.js';
import {
	listNotificationsQuerySchema,
	notificationIdParamSchema,
	type ListNotificationsQuery,
} from './notifications.schemas.js';
import { NotificationsService } from './notifications.service.js';

@Controller('users/me/notifications')
@ApiBearerAuth()
export class NotificationsController {
	constructor(private readonly notifications: NotificationsService) {}

	@Get()
	@HttpCode(HttpStatus.OK)
	async list(
		@Query({ schema: listNotificationsQuerySchema })
		query: ListNotificationsQuery,
		@Session() session: UserSession,
	) {
		const result = await this.notifications.listForUser(
			session.user.id,
			query,
		);
		return formatResponse(200, true, result, 'Notificações listadas');
	}

	@Get('unread-count')
	@HttpCode(HttpStatus.OK)
	async unreadCount(@Session() session: UserSession) {
		const result = await this.notifications.unreadCount(session.user.id);
		return formatResponse(200, true, result, 'Contagem de não lidas');
	}

	@Patch(':id/read')
	@HttpCode(HttpStatus.OK)
	async markRead(
		@Param({ schema: notificationIdParamSchema })
		params: { id: string },
		@Session() session: UserSession,
	) {
		await this.notifications.markRead(session.user.id, params.id);
		return formatResponse(
			200,
			true,
			{ id: params.id },
			'Notificação marcada como lida',
		);
	}

	@Post('read-all')
	@HttpCode(HttpStatus.OK)
	async markAllRead(@Session() session: UserSession) {
		const result = await this.notifications.markAllRead(session.user.id);
		return formatResponse(
			200,
			true,
			{ updated: result.updated },
			'Todas as notificações lidas',
		);
	}
}
