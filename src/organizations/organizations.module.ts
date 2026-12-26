import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AdminOrganizationsController } from './admin-organizations.controller.js';
import { OrganizationsController } from './organizations.controller.js';
import { OrganizationsService } from './organizations.service.js';

@Module({
	imports: [AuditModule],
	controllers: [OrganizationsController, AdminOrganizationsController],
	providers: [OrganizationsService],
	exports: [OrganizationsService],
})
export class OrganizationsModule {}
