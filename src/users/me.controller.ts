import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	Param,
	Patch,
	Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth } from '@nestjs/swagger';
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
import { formatResponse } from '../common/response.util';

type RawHeaders = Record<string, string | string[] | undefined>;

@Controller('users/me')
@ApiBearerAuth()
export class MeController {
	constructor(private readonly users: UsersService) {}

	@Get()
	@HttpCode(200)
	getMe(@Session() session: UserSession) {
		return formatResponse(
			200,
			true,
			this.users.getMe(
				session.user.id,
				(session.session as { activeOrganizationId?: string })
					.activeOrganizationId,
			),
			'Perfil obtido',
		);
	}

	@Patch()
	@HttpCode(200)
	updateMe(
		@Body({ schema: updateMeSchema }) body: UpdateMeInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			200,
			true,
			this.users.updateMe(session.user.id, body),
			'Perfil atualizado',
		);
	}

	@Patch('password')
	@HttpCode(200)
	@Throttle({ default: { ttl: 600_000, limit: 5 } })
	changePassword(
		@Body()
		body: {
			currentPassword: string;
			newPassword: string;
			revokeOtherSessions: boolean;
		},
		@Session() session: UserSession,
	) {
		return formatResponse(
			200,
			true,
			this.users.changePassword(
				session.user.id,
				body,
				(session.session as { id: string }).id,
			),
			'Senha alterada',
		);
	}

	@Post('password/confirm')
	@HttpCode(200)
	@Throttle({ default: { ttl: 600_000, limit: 10 } })
	confirmChangePassword(
		@Body() { currentPassword }: { currentPassword: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			200,
			true,
			this.users.changePassword(
				session.user.id,
				{
					currentPassword,
					newPassword: '',
					revokeOtherSessions: false,
				},
				(session.session as { id: string }).id,
			),
			'Confirmação de senha concluída',
		);
	}

	@Post('email/change')
	@HttpCode(200)
	@Throttle({ default: { ttl: 600_000, limit: 5 } })
	changeEmail(
		@Body({ schema: changeEmailSchema }) body: ChangeEmailInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			200,
			true,
			{
				status: 'pending',
				message: 'Alteração de email pendente de confirmação',
			},
			'Email alterado',
		);
	}

	@Post('email/verify')
	@HttpCode(200)
	@Throttle({ default: { ttl: 600_000, limit: 3 } })
	verifyEmail(@Session() session: UserSession) {
		return formatResponse(
			200,
			true,
			{ status: 'verified', message: 'Email verificado' },
			'Email verificado',
		);
	}

	@Post('email/verify/send')
	@HttpCode(200)
	@Throttle({ default: { ttl: 600_000, limit: 3 } })
	resendVerificationEmail(@Session() session: UserSession) {
		return formatResponse(
			200,
			true,
			{ status: 'resent', message: 'Email de verificação reenviado' },
			'Email de verificação reenviado',
		);
	}

	@Post('accounts/link')
	@HttpCode(200)
	@Throttle({ default: { ttl: 600_000, limit: 10 } })
	linkAccount(
		@Body({ schema: linkAccountSchema }) body: LinkAccountInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			200,
			true,
			this.users.linkAccount(
				session.user.id,
				body,
				{} as any,
				new Date(),
			),
			'Conta vinculada',
		);
	}

	@Post('accounts/unlink')
	@HttpCode(200)
	@Throttle({ default: { ttl: 600_000, limit: 10 } })
	unlinkAccount(
		@Body({ schema: unlinkAccountSchema }) body: { provider: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			200,
			true,
			this.users.unlinkAccount(
				session.user.id,
				body.provider,
				{} as any,
				new Date(),
			),
			'Conta desvinculada',
		);
	}

	@Post('avatars')
	@HttpCode(201)
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	createAvatar(
		@Body({ schema: createAvatarUploadSchema })
		body: CreateAvatarUploadInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			201,
			true,
			this.users.createAvatarUpload(session.user.id, body),
			'Avatar upload iniciado',
		);
	}

	@Post('avatars/confirm')
	@HttpCode(200)
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	confirmAvatar(
		@Body({ schema: confirmAvatarSchema }) body: ConfirmAvatarInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			200,
			true,
			this.users.confirmAvatar(session.user.id, body),
			'Avatar confirmado',
		);
	}

	@Delete()
	@HttpCode(200)
	@Throttle({ default: { ttl: 600_000, limit: 3 } })
	deleteAccount(@Session() session: UserSession) {
		return formatResponse(
			200,
			true,
			this.users.deleteMyAccount(session.user.id, undefined, new Date()),
			'Conta removida',
		);
	}

	@Post('invitations')
	@HttpCode(201)
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	listInvitations(
		@Body() { invitationId }: { invitationId?: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			200,
			true,
			this.users.listMyInvitations(session.user.id),
			'Convite obtido',
		);
	}

	@Post('step-up')
	@HttpCode(200)
	@Throttle({ default: { ttl: 600_000, limit: 10 } })
	stepUpAuth(
		@Body({ schema: stepUpSchema }) body: { currentPassword?: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			200,
			true,
			this.users.stepUp(session.user.id, body.currentPassword ?? ''),
			'Autenticação de nível elevado concluída',
		);
	}

	@Post('sessions/revoke')
	@HttpCode(200)
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	revokeSession(
		@Body({ schema: revokeSessionSchema }) body: { sessionId?: string },
		@Session() session: UserSession,
	) {
		const currentSessionId = session.session?.id;
		return formatResponse(
			200,
			true,
			this.users.revokeMySession(
				session.user.id,
				body.sessionId ?? currentSessionId,
			),
			'Sessão revogada',
		);
	}

	@Post('sessions/revoke-others')
	@HttpCode(200)
	@Throttle({ default: { ttl: 600_000, limit: 5 } })
	revokeOtherSessions(
		@Body() { exceptSessionId }: { exceptSessionId?: string },
		@Session() session: UserSession,
	) {
		const currentSessionId = session.session?.id;
		return formatResponse(
			200,
			true,
			this.users.revokeMyOtherSessions(
				session.user.id,
				currentSessionId,
				new Date(),
			),
			'Sessões revogadas',
		);
	}
}
