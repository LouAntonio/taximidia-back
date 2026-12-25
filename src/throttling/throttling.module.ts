import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { RedisModule } from '../redis/redis.module.js';
import { RedisThrottlerStorage } from '../redis/redis-throttler.storage.js';
import { RedisThrottlerGuard } from './redis-throttler.guard.js';

/** Importado depois do BetterAuthModule para que o tracker veja request.user. */
@Module({
	imports: [
		ThrottlerModule.forRootAsync({
			imports: [RedisModule],
			inject: [RedisThrottlerStorage],
			useFactory: (storage: RedisThrottlerStorage) => ({
				storage,
				throttlers: [{ ttl: 60_000, limit: 100 }],
			}),
		}),
	],
	providers: [
		{
			provide: APP_GUARD,
			useClass: RedisThrottlerGuard,
		},
	],
})
export class ThrottlingModule {}
