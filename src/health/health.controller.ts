import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { Controller, Get, HttpCode } from '@nestjs/common';
import {
	HealthCheck,
	HealthCheckService,
	PrismaHealthIndicator,
} from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import { formatResponse } from '../common/response.util';
import { PrismaService } from '../prisma/prisma.service.js';
import { QueuesHealthIndicator } from './queues.health.js';
import { RedisHealthIndicator } from './redis.health.js';

@AllowAnonymous()
@SkipThrottle()
@Controller()
export class HealthController {
	constructor(
		private readonly health: HealthCheckService,
		private readonly prisma: PrismaHealthIndicator,
		private readonly prismaService: PrismaService,
		private readonly redis: RedisHealthIndicator,
		private readonly queues: QueuesHealthIndicator,
	) {}

	/** Liveness: apenas confirma que o processo está vivo. */
	@Get('health')
	@HealthCheck()
	@HttpCode(200)
	live() {
		return formatResponse(
			200,
			true,
			this.health.check([]),
			'Verificação de saúde realizada',
		);
	}

	/** Readiness: Postgres, Redis e conexões das filas BullMQ. */
	@Get('ready')
	@HealthCheck()
	@HttpCode(200)
	ready() {
		return formatResponse(
			200,
			true,
			this.health.check([
				() => this.prisma.pingCheck('database', this.prismaService),
				() => this.redis.pingCheck('redis'),
				() => this.queues.isReady('queues'),
			]),
			'Sistema pronto',
		);
	}
}
