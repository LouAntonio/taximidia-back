import { Roles, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
	Body,
	Controller,
	Get,
	Headers,
	HttpCode,
	HttpStatus,
	Param,
	Patch,
	Post,
	Query,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { formatResponse } from '../common/response.util';
import { toWebHeaders } from './http-headers.js';
import {
	adminSetPasswordSchema,
	banUserSchema,
	changeAdminEmailSchema,
	createAdminUserSchema,
	listAdminUsersQuerySchema,
	revokeSessionSchema,
	setRoleSchema,
	updateAdminUserSchema,
	uuidParamSchema,
	type CreateAdminUserInput,
	type ListAdminUsersQuery,
	type UpdateAdminUserInput,
} from './users.schemas.js';
import { UsersService } from './users.service.js';

type RawHeaders = Record<string, string | string[] | undefined>;

/** Gestão administrativa de utilizadores — apenas papel global ADMIN. */
@Controller('admin/users')
@Roles(['ADMIN'])
@ApiBearerAuth()
export class AdminUsersController {
	constructor(private readonly users: UsersService) {}

	@Get()
	@HttpCode(HttpStatus.OK)
	list(
		@Query({ schema: listAdminUsersQuerySchema })
		query: ListAdminUsersQuery,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.listUsersAdmin(query),
			'Utilizadores listados',
		);
	}

	@Get(':id')
	@HttpCode(HttpStatus.OK)
	getOne(@Param({ schema: uuidParamSchema }) params: { id: string }) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.getUserAdmin(params.id),
			'Utilizador obtido',
		);
	}

	@Post()
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.CREATED)
	create(
		@Body({ schema: createAdminUserSchema }) body: CreateAdminUserInput,
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.CREATED,
			true,
			this.users.createUserAdmin(
				session.user.id,
				body,
				toWebHeaders(headers),
			),
			'Utilizador criado',
		);
	}

	@Patch(':id')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	update(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: updateAdminUserSchema }) body: UpdateAdminUserInput,
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.updateUserAdmin(
				session.user.id,
				params.id,
				body,
				toWebHeaders(headers),
			),
			'Utilizador atualizado',
		);
	}

	@Post(':id/change-email')
	@Throttle({ default: { ttl: 600_000, limit: 5 } })
	@HttpCode(HttpStatus.OK)
	changeEmail(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: changeAdminEmailSchema }) body: { newEmail: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.changeUserEmailAdmin(
				session.user.id,
				params.id,
				body.newEmail,
			),
			'Email do utilizador alterado',
		);
	}

	@Post(':id/set-role')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	@HttpCode(HttpStatus.OK)
	setRole(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: setRoleSchema })
		body: {
			role: 'ADMIN' | 'MODERATOR' | 'FLEET_MANAGER' | 'FINANCE' | 'USER';
		},
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.setUserRoleAdmin(
				session.user.id,
				params.id,
				body.role,
				toWebHeaders(headers),
			),
			'Papel do utilizador atualizado',
		);
	}

	@Post(':id/ban')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	ban(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: banUserSchema })
		body: { reason?: string; expiresInSeconds?: number },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.banUserAdmin(
				session.user.id,
				params.id,
				body.reason,
				body.expiresInSeconds,
				toWebHeaders(headers),
			),
			'Utilizador bloqueado',
		);
	}

	@Post(':id/unban')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	unban(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.unbanUserAdmin(
				session.user.id,
				params.id,
				toWebHeaders(headers),
			),
			'Utilizador desbloqueado',
		);
	}

	@Post(':id/set-password')
	@Throttle({ default: { ttl: 600_000, limit: 5 } })
	@HttpCode(HttpStatus.OK)
	setPassword(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: adminSetPasswordSchema }) body: { newPassword: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.setUserPasswordAdmin(
				session.user.id,
				params.id,
				body.newPassword,
				toWebHeaders(headers),
			),
			'Senha do utilizador redefinida',
		);
	}

	@Get(':id/sessions')
	@HttpCode(HttpStatus.OK)
	listSessions(@Param({ schema: uuidParamSchema }) params: { id: string }) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.listUserSessionsAdmin(params.id),
			'Sessões do utilizador',
		);
	}

	@Post(':id/sessions/revoke')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	revokeSession(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: revokeSessionSchema }) body: { sessionId: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.revokeUserSessionAdmin(
				session.user.id,
				params.id,
				body.sessionId,
			),
			'Sessão revogada',
		);
	}

	@Post(':id/sessions/revoke-all')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	revokeAllSessions(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.revokeAllUserSessionsAdmin(session.user.id, params.id),
			'Sessões revogadas',
		);
	}

	@Post(':id/soft-delete')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	@HttpCode(HttpStatus.OK)
	softDelete(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.softDeleteUserAdmin(session.user.id, params.id),
			'Utilizador removido',
		);
	}

	@Post(':id/restore')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	@HttpCode(HttpStatus.OK)
	restore(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.restoreUserAdmin(session.user.id, params.id),
			'Utilizador restaurado',
		);
	}
}
