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
} from '@nestjs/common';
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

@Controller()
export class FleetController {
	constructor(private readonly fleet: FleetService) {}

	@Get('vehicles')
	findAllVehicles(@Session() session: UserSession) {
		return this.fleet.findAllVehicles(session);
	}

	@Get('vehicles/:id')
	findOneVehicle(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
	) {
		return this.fleet.findOneVehicle(params.id);
	}

	@Post('vehicles')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	createVehicle(
		@Body({ schema: createVehicleSchema }) body: CreateVehicleInput,
		@Session() session: UserSession,
	) {
		return this.fleet.createVehicle(
			body,
			session.user.id,
			session.session?.activeOrganizationId,
		);
	}

	@Patch('vehicles/:id')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	updateVehicle(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: updateVehicleSchema }) body: UpdateVehicleInput,
		@Session() session: UserSession,
	) {
		return this.fleet.updateVehicle(params.id, body, session.user.id);
	}

	@Patch('vehicles/:id/gps')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	updateGps(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: updateGpsSchema })
		body: { latitude: number; longitude: number; recordPosition: boolean },
		@Session() session: UserSession,
	) {
		return this.fleet.updateGps(params.id, body, session.user.id);
	}

	@Delete('vehicles/:id')
	@HttpCode(204)
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	softDeleteVehicle(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.fleet.softDeleteVehicle(params.id, session.user.id);
	}

	@Get('sim-cards')
	findAllSimCards(@Session() session: UserSession) {
		return this.fleet.findAllSimCards(session);
	}

	@Post('sim-cards')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	createSimCard(
		@Body({ schema: createSimCardSchema }) body: CreateSimCardInput,
		@Session() session: UserSession,
	) {
		return this.fleet.createSimCard(
			body,
			session.user.id,
			session.session?.activeOrganizationId,
		);
	}

	@Patch('sim-cards/:id')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	updateSimCard(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: updateSimCardSchema }) body: UpdateSimCardInput,
		@Session() session: UserSession,
	) {
		return this.fleet.updateSimCard(params.id, body, session.user.id);
	}

	@Delete('sim-cards/:id')
	@HttpCode(204)
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	softDeleteSimCard(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.fleet.softDeleteSimCard(params.id, session.user.id);
	}

	@Get('screens')
	findAllScreens(@Session() session: UserSession) {
		return this.fleet.findAllScreens(session);
	}

	@Post('screens')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	createScreen(
		@Body({ schema: createScreenSchema }) body: CreateScreenInput,
		@Session() session: UserSession,
	) {
		return this.fleet.createScreen(body, session.user.id);
	}

	@Patch('screens/:id')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	updateScreen(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Body({ schema: updateScreenSchema }) body: UpdateScreenInput,
		@Session() session: UserSession,
	) {
		return this.fleet.updateScreen(params.id, body, session.user.id);
	}

	@Delete('screens/:id')
	@HttpCode(204)
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	softDeleteScreen(
		@Param('id', { schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.fleet.softDeleteScreen(params.id, session.user.id);
	}
}
