import {
	AllowAnonymous,
	Roles,
	Session,
	type UserSession,
} from '@thallesp/nestjs-better-auth';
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
import {
	createScreenSchema,
	createSimCardSchema,
	createVehicleBundleSchema,
	createVehicleSchema,
	listScreensQuerySchema,
	listSimCardsQuerySchema,
	listVehiclesQuerySchema,
	trackingQuerySchema,
	trajectoryQuerySchema,
	deviceGpsIngestSchema,
	updateGpsSchema,
	updateScreenSchema,
	updateSimCardSchema,
	updateVehicleSchema,
	uuidParamSchema,
	type CreateScreenInput,
	type CreateSimCardInput,
	type CreateVehicleBundleInput,
	type CreateVehicleInput,
	type ListScreensQuery,
	type ListSimCardsQuery,
	type ListVehiclesQuery,
	type TrackingQuery,
	type TrajectoryQuery,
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
	findAllVehicles(
		@Session() session: UserSession,
		@Query({ schema: listVehiclesQuerySchema }) query: ListVehiclesQuery,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.findAllVehicles(session, query),
			'Ve�culos encontrados',
		);
	}

	@Get('vehicles/options/partner-organizations')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	@HttpCode(HttpStatus.OK)
	listPartnerOrganizationOptions() {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.listPartnerOrganizationOptions(),
			'Organiza��es parceiras',
		);
	}

	@Get('fleet/tracking/vehicles')
	@HttpCode(HttpStatus.OK)
	listLiveTracking(
		@Session() session: UserSession,
		@Query({ schema: trackingQuerySchema }) query: TrackingQuery,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.listLiveTracking(session, query),
			'Posições em tempo real',
		);
	}

	@Get('fleet/tracking/drivers')
	@HttpCode(HttpStatus.OK)
	listTrackingDrivers(
		@Session() session: UserSession,
		@Query('organizationId') organizationId?: string,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.listTrackingDrivers(session, organizationId),
			'Condutores',
		);
	}

	@Get('fleet/tracking/vehicles/:id/trajectory')
	@HttpCode(HttpStatus.OK)
	getVehicleTrajectory(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
		@Query({ schema: trajectoryQuerySchema }) query: TrajectoryQuery,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.getVehicleTrajectory(params.id, session, query),
			'Trajecto do veículo',
		);
	}
	@Get('vehicles/:id')
	findOneVehicle(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.findOneVehicle(params.id, session),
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
			'Ve�culo criado',
		);
	}

	@Post('vehicles/bundle')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	@HttpCode(HttpStatus.CREATED)
	createVehicleBundle(
		@Body({ schema: createVehicleBundleSchema })
		body: CreateVehicleBundleInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.CREATED,
			true,
			this.fleet.createVehicleBundle(body, session.user.id),
			'Viatura registada com ecr� e SIM',
		);
	}

	@Patch('vehicles/:id')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	@HttpCode(HttpStatus.OK)
	updateVehicle(
		@Param({ schema: uuidParamSchema }) params: { id: string },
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
		@Param({ schema: uuidParamSchema }) params: { id: string },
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
	@HttpCode(HttpStatus.OK)
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	async softDeleteVehicle(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		await this.fleet.softDeleteVehicle(params.id, session.user.id);
		return formatResponse(HttpStatus.OK, true, null, 'Veículo removido');
	}

	@Get('sim-cards')
	findAllSimCards(
		@Session() session: UserSession,
		@Query({ schema: listSimCardsQuerySchema }) query: ListSimCardsQuery,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.findAllSimCards(session, query),
			'Sim cards encontrados',
		);
	}

	@Get('sim-cards/:id')
	findOneSimCard(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.findOneSimCard(params.id, session),
			'Sim card encontrado',
		);
	}

	@Post('fleet/screens/:id/device-token')
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	@HttpCode(HttpStatus.OK)
	generateScreenDeviceToken(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.generateScreenDeviceToken(params.id, session.user.id),
			'Token de dispositivo gerado',
		);
	}

	@AllowAnonymous()
	@Post('fleet/device/gps')
	@HttpCode(HttpStatus.OK)
	ingestDeviceGps(@Body({ schema: deviceGpsIngestSchema }) body: any) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.ingestScreenGps(body),
			'Posição recebida',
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
		@Param({ schema: uuidParamSchema }) params: { id: string },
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
	@HttpCode(HttpStatus.OK)
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	async softDeleteSimCard(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		await this.fleet.softDeleteSimCard(params.id, session.user.id);
		return formatResponse(HttpStatus.OK, true, null, 'Sim card removido');
	}

	@Get('screens')
	findAllScreens(
		@Session() session: UserSession,
		@Query({ schema: listScreensQuerySchema }) query: ListScreensQuery,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.findAllScreens(session, query),
			'Ecr�s encontrados',
		);
	}

	@Get('screens/:id')
	findOneScreen(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.fleet.findOneScreen(params.id, session),
			'Tela encontrada',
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
		@Param({ schema: uuidParamSchema }) params: { id: string },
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
	@HttpCode(HttpStatus.OK)
	@Roles(['ADMIN', 'FLEET_MANAGER'])
	async softDeleteScreen(
		@Param({ schema: uuidParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		await this.fleet.softDeleteScreen(params.id, session.user.id);
		return formatResponse(HttpStatus.OK, true, null, 'Tela removida');
	}
}
