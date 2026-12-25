import { Global, Inject, Module, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import type { Env } from '../config/env.validation.js';
import { REDIS } from './redis.constants.js';
import { RedisThrottlerStorage } from './redis-throttler.storage.js';

export { REDIS };

@Global()
@Module({
	providers: [
		{
			provide: REDIS,
			inject: [ConfigService],
			useFactory: (config: ConfigService<Env, true>) =>
				new Redis(config.get('REDIS_URL', { infer: true }), {
					// Necessário para o BullMQ (comandos bloqueantes) e para o storage do throttler.
					maxRetriesPerRequest: null,
				}),
		},
		RedisThrottlerStorage,
	],
	exports: [REDIS, RedisThrottlerStorage],
})
export class RedisModule implements OnModuleDestroy {
	constructor(@Inject(REDIS) private readonly redis: Redis) {}

	async onModuleDestroy(): Promise<void> {
		await this.redis.quit();
	}
}
