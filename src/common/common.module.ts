import { Module, type MiddlewareConsumer } from '@nestjs/common';
import { RequestIdMiddleware } from './request-id.middleware.js';

@Module({})
export class CommonModule {
	configure(consumer: MiddlewareConsumer): void {
		consumer.apply(RequestIdMiddleware).forRoutes('*');
	}
}
