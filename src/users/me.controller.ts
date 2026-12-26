import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
	Body,
	Controller,
	Delete,
	Get,
	Headers,
	HttpCode,
	Patch,
	Post,
} from '@nestjs/common';
import { toWebHeaders } from './http-headers.js';
import {
	changeEmailSchema,
	changePasswordSchema,
	confirmAvatarSchema,
	createAvatarUploadSchema,
	deleteMyAccountSchema,
	linkAccountSchema,
	revokeSessionSchema,
	sendVerificationEmailSchema,
	setPasswordSchema,
	unlinkAccountSchema,
	updateMeSchema,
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
		return this.users.getMe(session.user.id);
	}

	@Patch()
	updateMe(
		@Body({ schema: updateMeSchema }) body: UpdateMeInput,
		@Session() session: UserSession,
	) {
		return this.users.updateMe(session.user.id, body);
	}

	@Post('change-email')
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
		);
	}

	@Post('send-verification-email')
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

	@Post('change-password')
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
	setPassword(
		@Body({ schema: setPasswordSchema }) body: { newPassword: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.users.setPassword(
			session.user.id,
			body.newPassword,
			toWebHeaders(headers),
		);
	}

	@Get('accounts')
	listAccounts(@Session() session: UserSession) {
		return this.users.listMyAccounts(session.user.id);
	}

	@Post('accounts/link')
	linkAccount(
		@Body({ schema: linkAccountSchema }) body: LinkAccountInput,
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.users.linkAccount(
			session.user.id,
			body,
			toWebHeaders(headers),
		);
	}

	@Post('accounts/unlink')
	unlinkAccount(
		@Body({ schema: unlinkAccountSchema }) body: { accountId: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.users.unlinkAccount(
			session.user.id,
			body.accountId,
			toWebHeaders(headers),
		);
	}

	@Get('sessions')
	listSessions(@Session() session: UserSession) {
		return this.users.listMySessions(session.user.id, session.session.id);
	}

	@Post('sessions/revoke')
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
	revokeOtherSessions(@Session() session: UserSession) {
		return this.users.revokeMyOtherSessions(
			session.user.id,
			session.session.id,
		);
	}

	@Post('avatar/uploads')
	createAvatarUpload(
		@Body({ schema: createAvatarUploadSchema })
		body: CreateAvatarUploadInput,
		@Session() session: UserSession,
	) {
		return this.users.createAvatarUpload(session.user.id, body);
	}

	@Post('avatar/confirm')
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
	deleteMyAccount(
		@Body({ schema: deleteMyAccountSchema })
		body: { currentPassword?: string },
		@Session() session: UserSession,
	) {
		return this.users.deleteMyAccount(
			session.user.id,
			body.currentPassword,
		);
	}
}
