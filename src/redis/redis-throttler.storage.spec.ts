import { RedisThrottlerStorage } from './redis-throttler.storage.js';

type ExecResult = Array<[Error | null, unknown]>;

describe('RedisThrottlerStorage', () => {
	function createRedis(execResult: ExecResult) {
		const pexpire = jest.fn().mockResolvedValue(1);
		const set = jest.fn().mockResolvedValue('OK');
		const chain: Record<string, jest.Mock> = {
			pttl: jest.fn(() => chain),
			incr: jest.fn(() => chain),
			exec: jest.fn().mockResolvedValue(execResult),
		};
		return {
			redis: { multi: jest.fn(() => chain), pexpire, set } as never,
			pexpire,
			set,
		};
	}

	it('inicializa o TTL no primeiro pedido', async () => {
		const { redis, pexpire } = createRedis([
			[null, -2],
			[null, 1],
			[null, -1],
		]);
		const storage = new RedisThrottlerStorage(redis);

		const record = await storage.increment(
			'ip:1.2.3.4',
			60_000,
			100,
			0,
			'default',
		);

		expect(record).toEqual({
			totalHits: 1,
			timeToExpire: 60_000,
			isBlocked: false,
			timeToBlockExpire: 0,
		});
		expect(pexpire).toHaveBeenCalledWith(
			'throttler:default:ip:1.2.3.4',
			60_000,
		);
	});

	it('bloqueia quando ultrapassa o limite e define a chave de bloqueio', async () => {
		const { redis, set, pexpire } = createRedis([
			[null, -2],
			[null, 101],
			[null, 12_345],
		]);
		const storage = new RedisThrottlerStorage(redis);

		const record = await storage.increment(
			'user:abc',
			60_000,
			100,
			30_000,
			'default',
		);

		expect(record).toEqual({
			totalHits: 101,
			timeToExpire: 12_345,
			isBlocked: true,
			timeToBlockExpire: 30_000,
		});
		expect(set).toHaveBeenCalledWith(
			'throttler:default:user:abc:blocked',
			'1',
			'PX',
			30_000,
		);
		expect(pexpire).not.toHaveBeenCalled();
	});

	it('mantém o estado de bloqueio existente', async () => {
		const { redis, set } = createRedis([
			[null, 9_000],
			[null, 102],
			[null, 5_000],
		]);
		const storage = new RedisThrottlerStorage(redis);

		const record = await storage.increment(
			'ip:1.2.3.4',
			60_000,
			100,
			30_000,
			'default',
		);

		expect(record.isBlocked).toBe(true);
		expect(record.timeToBlockExpire).toBe(9_000);
		expect(set).not.toHaveBeenCalled();
	});
});
