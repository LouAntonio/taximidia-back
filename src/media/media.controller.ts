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
		return this.media.completeUpload(params.id, session.user.id);
	}

	@Post('creatives/:id/retry')
	retryProcessing(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.media.retryProcessing(params.id, session.user.id);
	}

	@Get('creatives')
	findAll(@Session() session: UserSession) {
		return this.media.findAll(
			String(session.user.role ?? 'USER'),
			session.session?.activeOrganizationId,
		);
	}

	@Get('creatives/:id')
	findOne(@Param('id', { schema: uuidParamSchema }) params: { id: string }) {
		return this.media.findOne(params.id);
	}

	@Delete('creatives/:id')
	@HttpCode(204)
	@Roles(['ADMIN'])
	softDelete(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.media.softDelete(params.id, session.user.id);
	}
}
