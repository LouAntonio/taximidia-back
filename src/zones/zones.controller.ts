import { Roles, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	Param,
	Patch,
	Post,
	Query,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import {
	assignVehiclesSchema,
	createZoneSchema,
	listZonesQuerySchema,
	updateZoneSchema,
	uuidParamSchema,
	type CreateZoneInput,
	type UpdateZoneInput,
} from './zones.schemas.js';
import { ZonesService } from './zones.service.js';

@Controller('zones')
@ApiBearerAuth()
export class ZonesController {
	constructor(private readonly zones: ZonesService) {}

	@Get()
	findAll(@Query({ schema: listZonesQuerySchema }) query: { city?: string }) {
		return this.zones.findAll(query.city);
	}

	@Get(':id')
	findOne(@Param({ schema: uuidParamSchema }) params: { id: string }) {
		return this.zones.findOne(params.id);
	}

	@Get(':id/vehicles')
	getVehicles(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.zones.getVehicles(
			params.id,
			String(session.user.role ?? 'USER'),
		);
	}

	@Post()
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	create(
		@Body({ schema: createZoneSchema }) body: CreateZoneInput,
		@Session() session: UserSession,
	) {
		return this.zones.create(body, session.user.id);
	}

	@Patch(':id')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	update(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: updateZoneSchema }) body: UpdateZoneInput,
		@Session() session: UserSession,
	) {
		return this.zones.update(params.id, body, session.user.id);
	}

	@Delete(':id')
	@HttpCode(204)
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	remove(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.zones.remove(params.id, session.user.id);
	}

	@Post(':id/vehicles')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	assignVehicles(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: assignVehiclesSchema })
		body: { vehicleIds: string[]; isPrimary?: boolean },
		@Session() session: UserSession,
	) {
		return this.zones.assignVehicles(
			params.id,
			body.vehicleIds,
			body.isPrimary,
			session.user.id,
		);
	}

	@Delete(':id/vehicles/:vehicleId')
	@HttpCode(204)
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	unassignVehicle(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Param('vehicleId', { schema: z.uuid() }) vehicleId: string,
		@Session() session: UserSession,
	) {
		return this.zones.unassignVehicle(
			params.id,
			vehicleId,
			session.user.id,
		);
	}
}
