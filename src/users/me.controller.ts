import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
	Body,
	Controller,
	Delete,
	Get,
	Headers,
	HttpCode,
	Param,
	Patch,
	Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { toWebHeaders } from './http-headers.js';
import {
	changeEmailSchema,
	changePasswordSchema,
	confirmAvatarSchema,
	createAvatarUploadSchema,
	deleteMyAccountSchema,
	invitationIdParamSchema,
	linkAccountSchema,
	revokeOtherSessionsSchema,
	revokeSessionSchema,
	sendVerificationEmailSchema,
	setActiveOrganizationSchema,
	setPasswordSchema,
	stepUpSchema,
	unlinkAccountSchema,
	updateMeSchema,
	uuidParamSchema,
	type ChangeEmailInput,
	type ChangePasswordInput,
	type ConfirmAvatarInput,
	type CreateAvatarUploadInput,
	type LinkAccountInput,
	type UpdateMeInput,
} from './users.schemas.js';
import { UsersService } from './users.service.js';

type RawHeaders = Record<string, string | string[] | undefined>;

@Controller('users/me')
export class MeController {
	constructor(private readonly users: UsersService) {}

	@Get()
	getMe(@Session() session: UserSession) {
		return this.users.getMe(
			session.user.id,
			(session.session as { activeOrganizationId?: string | null })
				.activeOrganizationId ?? null,
		);
	}

	@Patch()
	updateMe(
		@Body({ schema: updateMeSchema }) body: UpdateMeInput,
		@Session() session: UserSession,
	) {
		return this.users.updateMe(session.user.id, body);
	}

	@Post('change-email')
	@Throttle({ default: { ttl: 600_000, limit: 5 } })
	changeEmail(
		@Body({ schema: changeEmailSchema }) body: ChangeEmailInput,
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.users.changeEmail(
			session.user.id,
			body.newEmail,
			body.callbackURL,
			toWebHeaders(headers),
			session.session.createdAt,
			body.currentPassword,
		);
	}

	@Post('send-verification-email')
	@Throttle({ default: { ttl: 600_000, limit: 3 } })
	sendVerificationEmail(
		@Body({ schema: sendVerificationEmailSchema })
		body: { callbackURL?: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.users.sendVerificationEmail(
			session.user.id,
			body.callbackURL,
			toWebHeaders(headers),
		);
	}

	@Post('step-up')
	@Throttle({ default: { ttl: 600_000, limit: 10 } })
	stepUp(
		@Body({ schema: stepUpSchema }) body: { currentPassword: string },
		@Session() session: UserSession,
	) {
		return this.users.stepUp(session.user.id, body.currentPassword);
	}

	@Post('change-password')
	@Throttle({ default: { ttl: 600_000, limit: 5 } })
	changePassword(
		@Body({ schema: changePasswordSchema }) body: ChangePasswordInput,
		@Session() session: UserSession,
	) {
		return this.users.changePassword(
			session.user.id,
			body,
			session.session.id,
		);
	}

	@Post('set-password')
	@Throttle({ default: { ttl: 600_000, limit: 5 } })
	setPassword(
		@Body({ schema: setPasswordSchema })
		body: { newPassword: string; currentPassword?: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.users.setPassword(
			session.user.id,
			body.newPassword,
			toWebHeaders(headers),
			session.session.createdAt,
			body.currentPassword,
		);
	}

	@Get('accounts')
	listAccounts(@Session() session: UserSession) {
		return this.users.listMyAccounts(session.user.id);
	}

	@Post('accounts/link')
	@Throttle({ default: { ttl: 600_000, limit: 10 } })
	linkAccount(
		@Body({ schema: linkAccountSchema }) body: LinkAccountInput,
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.users.linkAccount(
			session.user.id,
			body,
			toWebHeaders(headers),
			session.session.createdAt,
			body.currentPassword,
		);
	}

	@Post('accounts/unlink')
	@Throttle({ default: { ttl: 600_000, limit: 10 } })
	unlinkAccount(
		@Body({ schema: unlinkAccountSchema })
		body: { accountId: string; currentPassword?: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.users.unlinkAccount(
			session.user.id,
			body.accountId,
			toWebHeaders(headers),
			session.session.createdAt,
			body.currentPassword,
		);
	}

	@Get('sessions')
	listSessions(@Session() session: UserSession) {
		return this.users.listMySessions(session.user.id, session.session.id);
	}

	@Post('sessions/revoke')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	revokeSession(
		@Body({ schema: revokeSessionSchema }) body: { sessionId: string },
		@Session() session: UserSession,
	) {
		return this.users.revokeMySession(
			session.user.id,
			body.sessionId,
			session.session.id,
		);
	}

	@Post('sessions/revoke-others')
	@Throttle({ default: { ttl: 600_000, limit: 5 } })
	revokeOtherSessions(
		@Body({ schema: revokeOtherSessionsSchema })
		body: { currentPassword?: string },
		@Session() session: UserSession,
	) {
		return this.users.revokeMyOtherSessions(
			session.user.id,
			session.session.id,
			session.session.createdAt,
			body.currentPassword,
		);
	}

	@Get('permissions')
	getPermissions(@Session() session: UserSession) {
		return this.users.getMyPermissions(
			session.user.id,
			(session.session as { activeOrganizationId?: string | null })
				.activeOrganizationId ?? null,
		);
	}

	@Get('organizations')
	listOrganizations(@Session() session: UserSession) {
		return this.users.listMyOrganizations(
			session.user.id,
			(session.session as { activeOrganizationId?: string | null })
				.activeOrganizationId ?? null,
		);
	}

	@Post('organizations/active')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	setActiveOrganization(
		@Body({ schema: setActiveOrganizationSchema })
		body: { organizationId: string | null },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.users.setActiveOrganization(
			session.user.id,
			body.organizationId,
			toWebHeaders(headers),
		);
	}

	@Post('organizations/:id/leave')
	@Throttle({ default: { ttl: 600_000, limit: 5 } })
	leaveOrganization(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: revokeOtherSessionsSchema })
		body: { currentPassword?: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.users.leaveOrganization(
			session.user.id,
			params.id,
			session.session.createdAt,
			body.currentPassword,
			toWebHeaders(headers),
		);
	}

	@Get('invitations')
	listInvitations(@Session() session: UserSession) {
		return this.users.listMyInvitations(session.user.id);
	}

	@Post('invitations/:id/accept')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	acceptInvitation(
		@Param('id', { schema: invitationIdParamSchema })
		params: { id: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.users.acceptMyInvitation(
			session.user.id,
			params.id,
			toWebHeaders(headers),
		);
	}

	@Post('invitations/:id/reject')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	rejectInvitation(
		@Param('id', { schema: invitationIdParamSchema })
		params: { id: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.users.rejectMyInvitation(
			session.user.id,
			params.id,
			toWebHeaders(headers),
		);
	}

	@Post('avatar/uploads')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	createAvatarUpload(
		@Body({ schema: createAvatarUploadSchema })
		body: CreateAvatarUploadInput,
		@Session() session: UserSession,
	) {
		return this.users.createAvatarUpload(session.user.id, body);
	}

	@Post('avatar/confirm')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	confirmAvatar(
		@Body({ schema: confirmAvatarSchema }) body: ConfirmAvatarInput,
		@Session() session: UserSession,
	) {
		return this.users.confirmAvatar(session.user.id, body);
	}

	@Delete('avatar')
	deleteAvatar(@Session() session: UserSession) {
		return this.users.deleteAvatar(session.user.id);
	}

	@Delete()
	@HttpCode(204)
	@Throttle({ default: { ttl: 600_000, limit: 3 } })
	deleteMyAccount(
		@Body({ schema: deleteMyAccountSchema })
		body: { currentPassword?: string },
		@Session() session: UserSession,
	) {
		return this.users.deleteMyAccount(
			session.user.id,
			body.currentPassword,
			session.session.createdAt,
		);
	}
}
