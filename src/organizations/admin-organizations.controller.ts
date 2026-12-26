import { Roles, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
	Body,
	Controller,
	Get,
	Param,
	Patch,
	Post,
	Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { OrganizationsService } from './organizations.service.js';
import {
	adminUpdateOrganizationSchema,
	listOrganizationsAdminQuerySchema,
	orgIdParamSchema,
	suspendOrganizationSchema,
	type AdminUpdateOrganizationInput,
	type ListOrganizationsAdminQuery,
} from './organizations.schemas.js';

@Controller('admin/organizations')
@Roles(['ADMIN'])
export class AdminOrganizationsController {
	constructor(private readonly organizations: OrganizationsService) {}

	@Get()
	list(
		@Query({ schema: listOrganizationsAdminQuerySchema })
		query: ListOrganizationsAdminQuery,
	) {
		return this.organizations.listOrganizationsAdmin(query);
	}

	@Get(':id')
	getOne(@Param('id', { schema: orgIdParamSchema }) params: { id: string }) {
		return this.organizations.getOrganizationAdmin(params.id);
	}

	@Patch(':id')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	update(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: adminUpdateOrganizationSchema })
		body: AdminUpdateOrganizationInput,
		@Session() session: UserSession,
	) {
		return this.organizations.updateOrganizationAdmin(
			session.user.id,
			params.id,
			body,
		);
	}

	@Post(':id/suspend')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	suspend(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: suspendOrganizationSchema }) body: { reason?: string },
		@Session() session: UserSession,
	) {
		return this.organizations.suspendOrganizationAdmin(
			session.user.id,
			params.id,
			body.reason,
		);
	}

	@Post(':id/unsuspend')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	unsuspend(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.organizations.unsuspendOrganizationAdmin(
			session.user.id,
			params.id,
		);
	}

	@Post(':id/soft-delete')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	softDelete(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.organizations.softDeleteOrganizationAdmin(
			session.user.id,
			params.id,
		);
	}

	@Post(':id/restore')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	restore(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.organizations.restoreOrganizationAdmin(
			session.user.id,
			params.id,
		);
	}
}
