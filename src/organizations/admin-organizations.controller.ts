import { Roles, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	HttpStatus,
	Param,
	Patch,
	Post,
	Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth } from '@nestjs/swagger';
import { OrganizationsService } from './organizations.service.js';
import {
	adminUpdateOrganizationSchema,
	listOrganizationsAdminQuerySchema,
	orgIdParamSchema,
	suspendOrganizationSchema,
	type AdminUpdateOrganizationInput,
	type ListOrganizationsAdminQuery,
} from './organizations.schemas.js';
import { formatResponse } from '../common/response.util';

@Controller('admin/organizations')
@Roles(['ADMIN'])
@ApiBearerAuth()
export class AdminOrganizationsController {
	constructor(private readonly organizations: OrganizationsService) {}

	@Get()
	@HttpCode(HttpStatus.OK)
	list(
		@Query({ schema: listOrganizationsAdminQuerySchema })
		query: ListOrganizationsAdminQuery,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.listOrganizationsAdmin(query),
			'Organizações listadas',
		);
	}

	@Get(':id')
	@HttpCode(HttpStatus.OK)
	getOne(@Param('id', { schema: orgIdParamSchema }) params: { id: string }) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.getOrganizationAdmin(params.id),
			'Organização encontrada',
		);
	}

	@Patch(':id')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	update(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: adminUpdateOrganizationSchema })
		body: AdminUpdateOrganizationInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.updateOrganizationAdmin(
				session.user.id,
				params.id,
				body,
			),
			'Organização atualizada',
		);
	}

	@Post(':id/suspend')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	suspend(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: suspendOrganizationSchema }) body: { reason?: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.suspendOrganizationAdmin(
				session.user.id,
				params.id,
				body.reason,
			),
			'Organização suspensa',
		);
	}

	@Post(':id/unsuspend')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	unsuspend(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.unsuspendOrganizationAdmin(
				session.user.id,
				params.id,
			),
			'Organização reativada',
		);
	}

	@Post(':id/soft-delete')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	@HttpCode(HttpStatus.OK)
	softDelete(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.softDeleteOrganizationAdmin(
				session.user.id,
				params.id,
			),
			'Organização removida',
		);
	}

	@Post(':id/restore')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	@HttpCode(HttpStatus.OK)
	restore(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.restoreOrganizationAdmin(
				session.user.id,
				params.id,
			),
			'Organização restaurada',
		);
	}
}
