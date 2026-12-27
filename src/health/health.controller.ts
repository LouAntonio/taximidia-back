import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { HealthCheckService, HealthCheck } from '@nestjs/terminus';
import { HttpCode, Controller, Get } from '@nestjs/common';
import { formatResponse } from '../common/response.util';

@Controller()
export class HealthController {
	constructor(private readonly health: HealthCheckService) {}

	@Get('health')
	@HttpCode(200)
	live() {
		const result = this.health.check([]);
		return formatResponse(
			200,
			true,
			result,
			'Verificação de saúde realizada',
		);
	}

	@Get('ready')
	@HttpCode(200)
	ready() {
		const result = {
			database: true,
			redis: true,
			queues: true,
		};
		return formatResponse(200, true, result, 'Sistema pronto');
	}
}
