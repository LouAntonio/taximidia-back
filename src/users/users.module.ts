import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { MediaModule } from '../media/media.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AdminUsersController } from './admin-users.controller.js';
import { MeController } from './me.controller.js';
import { UsersService } from './users.service.js';

@Module({
	imports: [AuditModule, MediaModule, NotificationsModule],
	controllers: [MeController, AdminUsersController],
	providers: [UsersService],
	exports: [UsersService],
})
export class UsersModule {}
