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
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import {
	createScreenSchema,
	createSimCardSchema,
	createVehicleSchema,
	updateGpsSchema,
	updateScreenSchema,
	updateSimCardSchema,
	updateVehicleSchema,
	uuidParamSchema,
	type CreateScreenInput,
	type CreateSimCardInput,
	type CreateVehicleInput,
	type UpdateScreenInput,
	type UpdateSimCardInput,
	type UpdateVehicleInput,
} from './fleet.schemas.js';
import { FleetService } from './fleet.service.js';
import { formatResponse } from '../common/response.util';

@Controller()
@ApiBearerAuth()
export class FleetController {
	constructor(private readonly fleet: FleetService) {}

	@Get('vehicles')
	@HttpCode(HttpStatus.OK)
	findAllVehicles(@Session() session: UserSession) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.findAllVehicles(session),
			'Veículos encontrados',
		);
	}

	@Get('vehicles/:id')
	findOneVehicle(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.findOneVehicle(params.id),
			'Veículo encontrado',
		);
	}

	@Post('vehicles')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	@HttpCode(HttpStatus.CREATED)
	createVehicle(
		@Body({ schema: createVehicleSchema }) body: CreateVehicleInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.CREATED,
			true,
			this.fleet.createVehicle(
				body,
				session.user.id,
				session.session?.activeOrganizationId,
			),
			'Veículo criado',
		);
	}

	@Patch('vehicles/:id')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	@HttpCode(HttpStatus.OK)
	updateVehicle(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: updateVehicleSchema }) body: UpdateVehicleInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.updateVehicle(params.id, body, session.user.id),
			'Veículo atualizado',
		);
	}

	@Patch('vehicles/:id/gps')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	@HttpCode(HttpStatus.OK)
	updateGps(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: updateGpsSchema })
		body: { latitude: number; longitude: number; recordPosition: boolean },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.updateGps(params.id, body, session.user.id),
			'GPS atualizado',
		);
	}

	@Delete('vehicles/:id')
	@HttpCode(204)
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	softDeleteVehicle(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		void this.fleet.softDeleteVehicle(params.id, session.user.id);
	}

	@Get('sim-cards')
	findAllSimCards(@Session() session: UserSession) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.findAllSimCards(session),
			'Sim cards encontrados',
		);
	}

	@Post('sim-cards')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	@HttpCode(HttpStatus.CREATED)
	createSimCard(
		@Body({ schema: createSimCardSchema }) body: CreateSimCardInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.CREATED,
			true,
			this.fleet.createSimCard(
				body,
				session.user.id,
				session.session?.activeOrganizationId,
			),
			'Sim card criado',
		);
	}

	@Patch('sim-cards/:id')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	@HttpCode(HttpStatus.OK)
	updateSimCard(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: updateSimCardSchema }) body: UpdateSimCardInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.updateSimCard(params.id, body, session.user.id),
			'Sim card atualizado',
		);
	}

	@Delete('sim-cards/:id')
	@HttpCode(204)
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	softDeleteSimCard(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		void this.fleet.softDeleteSimCard(params.id, session.user.id);
	}

	@Get('screens')
	findAllScreens(@Session() session: UserSession) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.findAllScreens(session),
			'Telas encontradas',
		);
	}

	@Post('screens')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	@HttpCode(HttpStatus.CREATED)
	createScreen(
		@Body({ schema: createScreenSchema }) body: CreateScreenInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.CREATED,
			true,
			this.fleet.createScreen(body, session.user.id),
			'Tela criada',
		);
	}

	@Patch('screens/:id')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	@HttpCode(HttpStatus.OK)
	updateScreen(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: updateScreenSchema }) body: UpdateScreenInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.updateScreen(params.id, body, session.user.id),
			'Tela atualizada',
		);
	}

	@Delete('screens/:id')
	@HttpCode(204)
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	softDeleteScreen(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		void this.fleet.softDeleteScreen(params.id, session.user.id);
	}
}
