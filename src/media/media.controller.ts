import { Roles, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	HttpStatus,
	Param,
	Post,
	Query,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
	createUploadSchema,
	deleteManyCreativesSchema,
	listCreativesQuerySchema,
	reviewCreativeSchema,
	uuidParamSchema,
	type CreateUploadInput,
	type ListCreativesQuery,
	type ReviewCreativeInput,
} from './media.schemas.js';
import { MediaService } from './media.service.js';
import { formatResponse } from '../common/response.util';

@Controller('media')
@ApiBearerAuth()
export class MediaController {
	constructor(private readonly media: MediaService) {}

	@Post('uploads')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.CREATED)
	createUpload(
		@Body({ schema: createUploadSchema }) body: CreateUploadInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.CREATED,
			true,
			this.media.createUpload(
				body,
				session.user.id,
				session.session?.activeOrganizationId,
				String(session.user.role ?? 'USER'),
			),
			'Upload iniciado',
		);
	}

	@Post('uploads/:id/complete')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	completeUpload(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.media.completeUpload(
				params.id,
				session.user.id,
				String(session.user.role ?? 'USER'),
				session.session?.activeOrganizationId,
			),
			'Upload finalizado',
		);
	}

	@Post('creatives/:id/retry')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	retryProcessing(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.media.retryProcessing(
				params.id,
				session.user.id,
				String(session.user.role ?? 'USER'),
				session.session?.activeOrganizationId,
			),
			'Reprocessamento iniciado',
		);
	}

	@Post('creatives/delete-many')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	deleteMany(
		@Body({ schema: deleteManyCreativesSchema }) body: { ids: string[] },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.media.removeMany(
				body.ids,
				session.user.id,
				String(session.user.role ?? 'USER'),
				session.session?.activeOrganizationId,
			),
			'Creatives removidos',
		);
	}

	/** Limpeza manual imediata (também corre de hora a hora via scheduler). */
	@Post('cleanup')
	@Throttle({ default: { ttl: 600_000, limit: 3 } })
	@Roles(['ADMIN'])
	@HttpCode(HttpStatus.OK)
	runCleanup(@Session() session: UserSession) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.media.runCleanup(session.user.id),
			'Limpeza realizada',
		);
	}

	@Get('creatives')
	findAll(
		@Query({ schema: listCreativesQuerySchema }) query: ListCreativesQuery,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.media.findAll(
				String(session.user.role ?? 'USER'),
				session.session?.activeOrganizationId,
				query,
			),
			'Creatives encontrados',
		);
	}

	@Post('creatives/:id/submit-review')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	submitForReview(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.media.submitForReview(
				params.id,
				session.user.id,
				String(session.user.role ?? 'USER'),
				session.session?.activeOrganizationId,
			),
			'Criativo submetido a revisão',
		);
	}

	@Post('creatives/:id/review')
	@Roles(['ADMIN', 'MODERATOR'])
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	reviewCreative(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: reviewCreativeSchema }) body: ReviewCreativeInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.media.reviewCreative(
				params.id,
				body,
				session.user.id,
				String(session.user.role ?? 'USER'),
				session.session?.activeOrganizationId,
			),
			body.decision === 'APPROVED'
				? 'Criativo aprovado'
				: 'Criativo rejeitado',
		);
	}

	@Get('creatives/:id')
	findOne(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.media.findOne(
				params.id,
				String(session.user.role ?? 'USER'),
				session.session?.activeOrganizationId,
			),
			'Creative encontrado',
		);
	}

	@Delete('creatives/:id')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	async softDelete(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		const result = await this.media.softDelete(
			params.id,
			session.user.id,
			String(session.user.role ?? 'USER'),
			session.session?.activeOrganizationId,
		);
		return formatResponse(HttpStatus.OK, true, result, 'Creative removido');
	}
}
