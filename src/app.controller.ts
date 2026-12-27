import { Controller, Get, Res, HttpCode, HttpStatus } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { AppService } from './app.service';
import { LUANDA_TIME_ZONE } from './common/time.js';
import type { Response } from 'express';

@Controller()
export class AppController {
	constructor(private readonly appService: AppService) {}

	@AllowAnonymous()
	@Get()
	@HttpCode(HttpStatus.OK)
	root(@Res() res: Response) {
		const now = new Date();
		const formatted = now.toLocaleString('pt-PT', {
			timeZone: LUANDA_TIME_ZONE,
		});
		const uptime = process.uptime();
		const uptimeFormatted = `${Math.floor(uptime / 86400)}d ${Math.floor(
			(uptime % 86400) / 3600,
		)}h ${Math.floor((uptime % 3600) / 60)}m ${Math.floor(uptime % 60)}s`;
		const response = {
			status: 'API online',
			uptime: uptimeFormatted,
			timestamp: `${formatted} (Luanda)`,
		};
		res.json(response);
	}
}
