import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
	Body,
	Controller,
	Delete,
	Get,
	Headers,
	HttpCode,
	HttpStatus,
	Param,
	Patch,
	Post,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { formatResponse } from '../common/response.util';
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
@ApiBearerAuth()
export class MeController {
	constructor(private readonly users: UsersService) {}

	@Get()
	@HttpCode(HttpStatus.OK)
	getMe(@Session() session: UserSession) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.getMe(
				session.user.id,
				(session.session as { activeOrganizationId?: string | null })
					.activeOrganizationId ?? null,
			),
			'Perfil obtido',
		);
	}

	@Patch()
	@HttpCode(HttpStatus.OK)
	updateMe(
		@Body({ schema: updateMeSchema }) body: UpdateMeInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.updateMe(session.user.id, body),
			'Perfil atualizado',
		);
	}

	@Post('change-email')
	@Throttle({ default: { ttl: 600_000, limit: 5 } })
	@HttpCode(HttpStatus.OK)
	changeEmail(
		@Body({ schema: changeEmailSchema }) body: ChangeEmailInput,
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.changeEmail(
				session.user.id,
				body.newEmail,
				body.callbackURL,
				toWebHeaders(headers),
				session.session.createdAt,
				body.currentPassword,
			),
			'Pedido de alteração de email registado',
		);
	}

	@Post('send-verification-email')
	@Throttle({ default: { ttl: 600_000, limit: 3 } })
	@HttpCode(HttpStatus.OK)
	sendVerificationEmail(
		@Body({ schema: sendVerificationEmailSchema })
		body: { callbackURL?: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.sendVerificationEmail(
				session.user.id,
				body.callbackURL,
				toWebHeaders(headers),
			),
			'Email de verificação enviado',
		);
	}

	@Post('step-up')
	@Throttle({ default: { ttl: 600_000, limit: 10 } })
	@HttpCode(HttpStatus.OK)
	stepUp(
		@Body({ schema: stepUpSchema }) body: { currentPassword: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.stepUp(session.user.id, body.currentPassword),
			'Step-up confirmado',
		);
	}

	@Post('change-password')
	@Throttle({ default: { ttl: 600_000, limit: 5 } })
	@HttpCode(HttpStatus.OK)
	changePassword(
		@Body({ schema: changePasswordSchema }) body: ChangePasswordInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.changePassword(
				session.user.id,
				body,
				session.session.id,
			),
			'Senha alterada',
		);
	}

	@Post('set-password')
	@Throttle({ default: { ttl: 600_000, limit: 5 } })
	@HttpCode(HttpStatus.OK)
	setPassword(
		@Body({ schema: setPasswordSchema })
		body: { newPassword: string; currentPassword?: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.setPassword(
				session.user.id,
				body.newPassword,
				toWebHeaders(headers),
				session.session.createdAt,
				body.currentPassword,
			),
			'Senha definida',
		);
	}

	@Get('accounts')
	@HttpCode(HttpStatus.OK)
	listAccounts(@Session() session: UserSession) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.listMyAccounts(session.user.id),
			'Contas vinculadas',
		);
	}

	@Post('accounts/link')
	@Throttle({ default: { ttl: 600_000, limit: 10 } })
	@HttpCode(HttpStatus.OK)
	linkAccount(
		@Body({ schema: linkAccountSchema }) body: LinkAccountInput,
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.linkAccount(
				session.user.id,
				body,
				toWebHeaders(headers),
				session.session.createdAt,
				body.currentPassword,
			),
			'Vinculação de conta iniciada',
		);
	}

	@Post('accounts/unlink')
	@Throttle({ default: { ttl: 600_000, limit: 10 } })
	@HttpCode(HttpStatus.OK)
	unlinkAccount(
		@Body({ schema: unlinkAccountSchema })
		body: { accountId: string; currentPassword?: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.unlinkAccount(
				session.user.id,
				body.accountId,
				toWebHeaders(headers),
				session.session.createdAt,
				body.currentPassword,
			),
			'Conta desvinculada',
		);
	}

	@Get('sessions')
	@HttpCode(HttpStatus.OK)
	listSessions(@Session() session: UserSession) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.listMySessions(session.user.id, session.session.id),
			'Sessões ativas',
		);
	}

	@Post('sessions/revoke')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	revokeSession(
		@Body({ schema: revokeSessionSchema }) body: { sessionId: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.revokeMySession(
				session.user.id,
				body.sessionId,
				session.session.id,
			),
			'Sessão revogada',
		);
	}

	@Post('sessions/revoke-others')
	@Throttle({ default: { ttl: 600_000, limit: 5 } })
	@HttpCode(HttpStatus.OK)
	revokeOtherSessions(
		@Body({ schema: revokeOtherSessionsSchema })
		body: { currentPassword?: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.revokeMyOtherSessions(
				session.user.id,
				session.session.id,
				session.session.createdAt,
				body.currentPassword,
			),
			'Outras sessões revogadas',
		);
	}

	@Get('permissions')
	@HttpCode(HttpStatus.OK)
	getPermissions(@Session() session: UserSession) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.getMyPermissions(
				session.user.id,
				(session.session as { activeOrganizationId?: string | null })
					.activeOrganizationId ?? null,
			),
			'Permissões obtidas',
		);
	}

	@Get('organizations')
	@HttpCode(HttpStatus.OK)
	listOrganizations(@Session() session: UserSession) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.listMyOrganizations(
				session.user.id,
				(session.session as { activeOrganizationId?: string | null })
					.activeOrganizationId ?? null,
			),
			'Organizações obtidas',
		);
	}

	@Post('organizations/active')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	setActiveOrganization(
		@Body({ schema: setActiveOrganizationSchema })
		body: { organizationId: string | null },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.setActiveOrganization(
				session.user.id,
				body.organizationId,
				toWebHeaders(headers),
			),
			'Organização ativa atualizada',
		);
	}

	@Post('organizations/:id/leave')
	@Throttle({ default: { ttl: 600_000, limit: 5 } })
	@HttpCode(HttpStatus.OK)
	leaveOrganization(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: revokeOtherSessionsSchema })
		body: { currentPassword?: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.leaveOrganization(
				session.user.id,
				params.id,
				session.session.createdAt,
				body.currentPassword,
				toWebHeaders(headers),
			),
			'Saída da organização registada',
		);
	}

	@Get('invitations')
	@HttpCode(HttpStatus.OK)
	listInvitations(@Session() session: UserSession) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.listMyInvitations(session.user.id),
			'Convites obtidos',
		);
	}

	@Post('invitations/:id/accept')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	acceptInvitation(
		@Param({ schema: invitationIdParamSchema })
		params: { id: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.acceptMyInvitation(
				session.user.id,
				params.id,
				toWebHeaders(headers),
			),
			'Convite aceite',
		);
	}

	@Post('invitations/:id/reject')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	rejectInvitation(
		@Param({ schema: invitationIdParamSchema })
		params: { id: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.rejectMyInvitation(
				session.user.id,
				params.id,
				toWebHeaders(headers),
			),
			'Convite rejeitado',
		);
	}

	@Post('avatar/uploads')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	@HttpCode(HttpStatus.CREATED)
	createAvatarUpload(
		@Body({ schema: createAvatarUploadSchema })
		body: CreateAvatarUploadInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.CREATED,
			true,
			this.users.createAvatarUpload(session.user.id, body),
			'Upload de avatar iniciado',
		);
	}

	@Post('avatar/confirm')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	@HttpCode(HttpStatus.OK)
	confirmAvatar(
		@Body({ schema: confirmAvatarSchema }) body: ConfirmAvatarInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.confirmAvatar(session.user.id, body),
			'Avatar confirmado',
		);
	}

	@Delete('avatar')
	@HttpCode(HttpStatus.OK)
	deleteAvatar(@Session() session: UserSession) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.deleteAvatar(session.user.id),
			'Avatar removido',
		);
	}

	@Delete()
	@Throttle({ default: { ttl: 600_000, limit: 3 } })
	@HttpCode(HttpStatus.OK)
	deleteMyAccount(
		@Body({ schema: deleteMyAccountSchema })
		body: { currentPassword?: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.users.deleteMyAccount(
				session.user.id,
				body.currentPassword,
				session.session.createdAt,
			),
			'Conta removida',
		);
	}
}
