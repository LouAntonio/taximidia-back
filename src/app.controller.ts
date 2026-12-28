import { Controller, Get, Res, HttpCode, HttpStatus } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { LUANDA_TIME_ZONE } from './common/time.js';
import type { Response } from 'express';

@Controller()
export class AppController {
	@AllowAnonymous()
	@Get()
	@HttpCode(HttpStatus.OK)
	/**
	 * Exceção deliberada ao envelope `formatResponse`: a raiz é o
	 * contrato de probe/monitor externo (`{ status, uptime, timestamp }`
	 * com timestamp Africa/Luanda), coberto por `app.controller.spec.ts`
	 * e `test/app.e2e-spec.ts`. Mudar o formato exige actualizar ambos.
	 */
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
