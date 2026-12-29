import { Roles, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { Controller, Get, HttpCode, HttpStatus, Query } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { formatResponse } from '../common/response.util.js';
import {
	dashboardQuerySchema,
	type DashboardQuery,
} from './dashboard.schemas.js';
import { DashboardService } from './dashboard.service.js';

@Controller('dashboard')
@ApiBearerAuth()
export class DashboardController {
	constructor(private readonly dashboard: DashboardService) {}

	@Get('admin')
	@Roles(['ADMIN'])
	@HttpCode(HttpStatus.OK)
	admin(@Query({ schema: dashboardQuerySchema }) query: DashboardQuery) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.dashboard.admin(query),
			'Visão geral',
		);
	}

	@Get('fleet')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	@HttpCode(HttpStatus.OK)
	fleet(@Query({ schema: dashboardQuerySchema }) query: DashboardQuery) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.dashboard.fleet(query),
			'Visão geral',
		);
	}

	@Get('moderation')
	@Roles(['ADMIN', 'MODERATOR'])
	@HttpCode(HttpStatus.OK)
	moderation(@Query({ schema: dashboardQuerySchema }) query: DashboardQuery) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.dashboard.moderation(query),
			'Visão geral',
		);
	}

	@Get('finance')
	@Roles(['ADMIN', 'FINANCE'])
	@HttpCode(HttpStatus.OK)
	finance(@Query({ schema: dashboardQuerySchema }) query: DashboardQuery) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.dashboard.finance(query),
			'Visão geral',
		);
	}

	@Get('advertiser')
	@HttpCode(HttpStatus.OK)
	advertiser(
		@Session() session: UserSession,
		@Query({ schema: dashboardQuerySchema }) query: DashboardQuery,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.dashboard.advertiser(session, query),
			'Visão geral',
		);
	}

	@Get('partner')
	@HttpCode(HttpStatus.OK)
	partner(
		@Session() session: UserSession,
		@Query({ schema: dashboardQuerySchema }) query: DashboardQuery,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.dashboard.partner(session, query),
			'Visão geral',
		);
	}
}
