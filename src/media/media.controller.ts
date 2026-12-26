import { Roles, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	Param,
	Post,
} from '@nestjs/common';
import {
	createUploadSchema,
	deleteManyCreativesSchema,
	uuidParamSchema,
	type CreateUploadInput,
} from './media.schemas.js';
import { MediaService } from './media.service.js';

@Controller('media')
export class MediaController {
	constructor(private readonly media: MediaService) {}

	@Post('uploads')
	createUpload(
		@Body({ schema: createUploadSchema }) body: CreateUploadInput,
		@Session() session: UserSession,
	) {
		return this.media.createUpload(
			body,
			session.user.id,
			session.session?.activeOrganizationId,
		);
	}

	@Post('uploads/:id/complete')
	completeUpload(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.media.completeUpload(
			params.id,
			session.user.id,
			String(session.user.role ?? 'USER'),
			session.session?.activeOrganizationId,
		);
	}

	@Post('creatives/:id/retry')
	retryProcessing(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.media.retryProcessing(
			params.id,
			session.user.id,
			String(session.user.role ?? 'USER'),
			session.session?.activeOrganizationId,
		);
	}

	@Post('creatives/delete-many')
	deleteMany(
		@Body({ schema: deleteManyCreativesSchema }) body: { ids: string[] },
		@Session() session: UserSession,
	) {
		return this.media.removeMany(
			body.ids,
			session.user.id,
			String(session.user.role ?? 'USER'),
			session.session?.activeOrganizationId,
		);
	}

	/** Limpeza manual imediata (também corre de hora a hora via scheduler). */
	@Post('cleanup')
	@Roles(['ADMIN'])
	runCleanup(@Session() session: UserSession) {
		return this.media.runCleanup(session.user.id);
	}

	@Get('creatives')
	findAll(@Session() session: UserSession) {
		return this.media.findAll(
			String(session.user.role ?? 'USER'),
			session.session?.activeOrganizationId,
		);
	}

	@Get('creatives/:id')
	findOne(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.media.findOne(
			params.id,
			String(session.user.role ?? 'USER'),
			session.session?.activeOrganizationId,
		);
	}

	@Delete('creatives/:id')
	@HttpCode(204)
	softDelete(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.media.softDelete(
			params.id,
			session.user.id,
			String(session.user.role ?? 'USER'),
			session.session?.activeOrganizationId,
		);
	}
}
