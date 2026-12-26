import { Roles, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
	Body,
	Controller,
	Get,
	Headers,
	Param,
	Patch,
	Post,
	Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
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
export class AdminUsersController {
	constructor(private readonly users: UsersService) {}

	@Get()
	list(
		@Query({ schema: listAdminUsersQuerySchema })
		query: ListAdminUsersQuery,
	) {
		return this.users.listUsersAdmin(query);
	}

	@Get(':id')
	getOne(@Param('id', { schema: uuidParamSchema }) params: { id: string }) {
		return this.users.getUserAdmin(params.id);
	}

	@Post()
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	create(
		@Body({ schema: createAdminUserSchema }) body: CreateAdminUserInput,
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.users.createUserAdmin(
			session.user.id,
			body,
			toWebHeaders(headers),
		);
	}

	@Patch(':id')
	update(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: updateAdminUserSchema }) body: UpdateAdminUserInput,
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.users.updateUserAdmin(
			session.user.id,
			params.id,
			body,
			toWebHeaders(headers),
		);
	}

	@Post(':id/change-email')
	changeEmail(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: changeAdminEmailSchema }) body: { newEmail: string },
		@Session() session: UserSession,
	) {
		return this.users.changeUserEmailAdmin(
			session.user.id,
			params.id,
			body.newEmail,
		);
	}

	@Post(':id/set-role')
	setRole(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: setRoleSchema })
		body: {
			role: 'ADMIN' | 'MODERATOR' | 'FLEET_MANAGER' | 'FINANCE' | 'USER';
		},
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.users.setUserRoleAdmin(
			session.user.id,
			params.id,
			body.role,
			toWebHeaders(headers),
		);
	}

	@Post(':id/ban')
	ban(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: banUserSchema })
		body: { reason?: string; expiresInSeconds?: number },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.users.banUserAdmin(
			session.user.id,
			params.id,
			body.reason,
			body.expiresInSeconds,
			toWebHeaders(headers),
		);
	}

	@Post(':id/unban')
	unban(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.users.unbanUserAdmin(
			session.user.id,
			params.id,
			toWebHeaders(headers),
		);
	}

	@Post(':id/set-password')
	setPassword(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: adminSetPasswordSchema }) body: { newPassword: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.users.setUserPasswordAdmin(
			session.user.id,
			params.id,
			body.newPassword,
			toWebHeaders(headers),
		);
	}

	@Get(':id/sessions')
	listSessions(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
	) {
		return this.users.listUserSessionsAdmin(params.id);
	}

	@Post(':id/sessions/revoke')
	revokeSession(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: revokeSessionSchema }) body: { sessionId: string },
		@Session() session: UserSession,
	) {
		return this.users.revokeUserSessionAdmin(
			session.user.id,
			params.id,
			body.sessionId,
		);
	}

	@Post(':id/sessions/revoke-all')
	revokeAllSessions(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.users.revokeAllUserSessionsAdmin(
			session.user.id,
			params.id,
		);
	}

	@Post(':id/soft-delete')
	softDelete(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.users.softDeleteUserAdmin(session.user.id, params.id);
	}

	@Post(':id/restore')
	restore(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.users.restoreUserAdmin(session.user.id, params.id);
	}
}
