import { Inject, Injectable } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type Redis from 'ioredis';
import { REDIS } from './redis.constants.js';

interface ThrottlerStorageRecord {
	totalHits: number;
	timeToExpire: number;
	isBlocked: boolean;
	timeToBlockExpire: number;
}

/** Storage partilhado do @nestjs/throttler em Redis (contadores por instância não são suficientes). */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
	constructor(@Inject(REDIS) private readonly redis: Redis) {}

	async increment(
		key: string,
		ttl: number,
		limit: number,
		blockDuration: number,
		throttlerName: string,
	): Promise<ThrottlerStorageRecord> {
		const prefix = `throttler:${throttlerName}:${key}`;
		const hitsKey = prefix;
		const blockKey = `${prefix}:blocked`;

		const result = await this.redis
			.multi()
			.pttl(blockKey)
			.incr(hitsKey)
			.pttl(hitsKey)
			.exec();

		if (!result) {
			throw new Error('Redis multi failed for throttler increment');
		}

		const [blockTtlResult, hitsResult, hitsTtlResult] = result;
		// PTTL devolve -2 quando a chave não existe e -1 quando não tem expiração.
		const blockTtl = Math.max(0, Number(blockTtlResult[1] ?? 0));
		const totalHits = Number(hitsResult[1] ?? 0);
		let timeToExpire = Number(hitsTtlResult[1] ?? -1);
		let isBlocked = blockTtl > 0;
		let timeToBlockExpire = blockTtl;

		if (totalHits === 1 || timeToExpire < 0) {
			await this.redis.pexpire(hitsKey, ttl);
			timeToExpire = ttl;
		}

		if (totalHits > limit && blockDuration > 0 && !isBlocked) {
			await this.redis.set(blockKey, '1', 'PX', blockDuration);
			isBlocked = true;
			timeToBlockExpire = blockDuration;
		}

		return { totalHits, timeToExpire, isBlocked, timeToBlockExpire };
	}
}
