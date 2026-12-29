import { Roles, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
	Body,
	Controller,
	Get,
	HttpCode,
	HttpStatus,
	Patch,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { formatResponse } from '../common/response.util.js';
import {
	updateSettingsSchema,
	type UpdateSettingsInput,
} from './settings.schemas.js';
import { SettingsService } from './settings.service.js';

@Controller('settings')
@ApiBearerAuth()
@Roles(['ADMIN'])
export class SettingsController {
	constructor(private readonly settings: SettingsService) {}

	@Get()
	@HttpCode(HttpStatus.OK)
	list() {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.settings.list(),
			'Definições listadas',
		);
	}

	@Patch()
	@HttpCode(HttpStatus.OK)
	update(
		@Body({ schema: updateSettingsSchema }) body: UpdateSettingsInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.settings.update(
				session.user.id,
				session.session.createdAt,
				body.currentPassword,
				body.entries,
			),
			'Definições actualizadas',
		);
	}
}
