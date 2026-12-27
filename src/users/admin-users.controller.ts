import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	HttpStatus,
	Headers,
	Param,
	Patch,
	Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { formatResponse } from '../common/response.util';
import { UsersService } from './users.service.js';
import { Roles, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { ApiBearerAuth } from '@nestjs/swagger';

type Role = 'ADMIN' | 'MODERATOR' | 'FLEET_MANAGER' | 'FINANCE' | 'USER';

@Controller('admin/users')
@Roles(['ADMIN'])
@ApiBearerAuth()
export class AdminUsersController {
	constructor(private readonly users: UsersService) {}

	@Get()
	@HttpCode(HttpStatus.OK)
	list(
		@Query()
		query:
			| {
					limit?: number;
					offset?: number;
					role?: string;
					banned?: boolean;
					search?: string;
			  }
			| {
					page?: number;
					pageSize?: number;
					sortBy?: string;
					sortOrder?: string;
					search?: string;
					role?: string;
					banned?: boolean;
			  },
	) {
		return formatResponse(
			200,
			true,
			this.users.listUsersAdmin(query as any),
			'Usuários listados',
		);
	}

	@Get(':id')
	@HttpCode(HttpStatus.OK)
	getOne(@Param('id') id: string, @Session() session: UserSession) {
		const actorId = session.user?.id;
		return formatResponse(
			200,
			true,
			this.users.getUserAdmin(id),
			'Usuário obtido',
		);
	}

	@Patch(':id/role')
	@HttpCode(HttpStatus.OK)
	updateRole(
		@Param('id') id: string,
		@Body() body: { role: Role },
		@Session() session: UserSession,
	) {
		const actorId = session.user?.id;
		return formatResponse(
			200,
			true,
			this.users.setUserRoleAdmin(
				actorId ?? 'system',
				id,
				body.role,
				{} as Headers,
			),
			'Função do usuário atualizada',
		);
	}

	@Patch(':id/password')
	@HttpCode(HttpStatus.OK)
	changePassword(
		@Param('id') id: string,
		@Body() body: { newPassword: string; currentPassword?: string },
		@Session() session: UserSession,
	) {
		const actorId = session.user?.id;
		return formatResponse(
			200,
			true,
			this.users.setUserPasswordAdmin(
				actorId ?? 'system',
				id,
				body.newPassword,
				{} as Headers,
			),
			'Senha do usuário alterada',
		);
	}

	@Patch(':id/ban')
	@HttpCode(HttpStatus.OK)
	ban(
		@Param('id') id: string,
		@Body() body: { reason: string; banned: boolean },
		@Session() session: UserSession,
	) {
		const actorId = session.user?.id;
		return formatResponse(
			200,
			true,
			this.users.banUserAdmin(
				actorId ?? 'system',
				id,
				body.reason,
				undefined,
				{} as Headers,
			),
			'Status do usuário atualizado',
		);
	}

	@Patch(':id/restore')
	@HttpCode(HttpStatus.OK)
	restore(@Param('id') id: string, @Session() session: UserSession) {
		const actorId = session.user?.id;
		return formatResponse(
			200,
			true,
			this.users.restoreUserAdmin(actorId ?? 'system', id),
			'Usuário restaurado',
		);
	}

	@Delete(':id')
	@HttpCode(HttpStatus.NO_CONTENT)
	softDelete(@Param('id') id: string) {
		return formatResponse(204, true, null, 'Usuário removido');
	}
}
