import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { Controller, Get, HttpCode, HttpStatus, Query } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { formatResponse } from '../common/response.util.js';
import { AuditService } from './audit.service.js';
import { listAuditQuerySchema, type ListAuditQuery } from './audit.schemas.js';

@Controller('audit')
@ApiBearerAuth()
export class AuditController {
	constructor(private readonly audit: AuditService) {}

	/** Lista escopada por papel/organização (ver AuditService.list). */
	@Get()
	@HttpCode(HttpStatus.OK)
	list(
		@Query({ schema: listAuditQuerySchema }) query: ListAuditQuery,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.audit.list(
				{
					userId: session.user.id,
					role: String(session.user.role ?? 'USER'),
				},
				query,
			),
			'Auditorias listadas',
		);
	}
}
