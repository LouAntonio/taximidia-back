import { Inject, Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import type Redis from 'ioredis';
import { REDIS } from '../redis/redis.constants.js';

@Injectable()
export class RedisHealthIndicator {
	constructor(
		private readonly healthIndicatorService: HealthIndicatorService,
		@Inject(REDIS) private readonly redis: Redis,
	) {}

	async pingCheck(key: string) {
		const indicator = this.healthIndicatorService.check(key);
		try {
			const pong = await this.redis.ping();
			return pong === 'PONG' ? indicator.up() : indicator.down({ pong });
		} catch (error) {
			return indicator.down({ message: (error as Error).message });
		}
	}
}
