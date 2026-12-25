import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/** Conta por utilizador autenticado (vindo do Better Auth) ou por IP anónimo. */
@Injectable()
export class RedisThrottlerGuard extends ThrottlerGuard {
	protected async getTracker(req: Record<string, any>): Promise<string> {
		const userId = req.user?.id ?? req.session?.user?.id;
		return userId ? `user:${String(userId)}` : `ip:${String(req.ip)}`;
	}
}
