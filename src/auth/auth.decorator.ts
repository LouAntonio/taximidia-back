import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export const AuthUser = createParamDecorator(
	(_data: string | undefined, context: ExecutionContext) => {
		const request = context.switchToHttp().getRequest();
		return request.user?.[_data ?? 'userId'];
	},
);
