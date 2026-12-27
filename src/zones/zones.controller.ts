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
import { ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { formatResponse } from '../common/response.util';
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
	@HttpCode(HttpStatus.OK)
	findAll(@Query({ schema: listZonesQuerySchema }) query: { city?: string }) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.zones.findAll(query.city),
			'Zonas encontradas',
		);
	}

	@Get(':id')
	@HttpCode(HttpStatus.OK)
	findOne(@Param({ schema: uuidParamSchema }) params: { id: string }) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.zones.findOne(params.id),
			'Zona encontrada',
		);
	}

	@Get(':id/vehicles')
	@HttpCode(HttpStatus.OK)
	getVehicles(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.zones.getVehicles(
				params.id,
				String(session.user.role ?? 'USER'),
			),
			'Viaturas da zona',
		);
	}

	@Post()
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	@HttpCode(HttpStatus.CREATED)
	create(
		@Body({ schema: createZoneSchema }) body: CreateZoneInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.CREATED,
			true,
			this.zones.create(body, session.user.id),
			'Zona criada',
		);
	}

	@Patch(':id')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	@HttpCode(HttpStatus.OK)
	update(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: updateZoneSchema }) body: UpdateZoneInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.zones.update(params.id, body, session.user.id),
			'Zona atualizada',
		);
	}

	@Delete(':id')
	@HttpCode(HttpStatus.OK)
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	async remove(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		await this.zones.remove(params.id, session.user.id);
		return formatResponse(HttpStatus.OK, true, null, 'Zona removida');
	}

	@Post(':id/vehicles')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	@HttpCode(HttpStatus.CREATED)
	assignVehicles(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: assignVehiclesSchema })
		body: { vehicleIds: string[]; isPrimary?: boolean },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.CREATED,
			true,
			this.zones.assignVehicles(
				params.id,
				body.vehicleIds,
				body.isPrimary,
				session.user.id,
			),
			'Viaturas atribuídas à zona',
		);
	}

	@Delete(':id/vehicles/:vehicleId')
	@HttpCode(HttpStatus.OK)
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	async unassignVehicle(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Param('vehicleId', { schema: z.uuid() }) vehicleId: string,
		@Session() session: UserSession,
	) {
		await this.zones.unassignVehicle(params.id, vehicleId, session.user.id);
		return formatResponse(
			HttpStatus.OK,
			true,
			null,
			'Viatura removida da zona',
		);
	}
}
