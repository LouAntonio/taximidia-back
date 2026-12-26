import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { GeoModule } from '../geo/geo.module.js';
import { ZonesController } from './zones.controller.js';
import { ZonesService } from './zones.service.js';

@Module({
	imports: [GeoModule, AuditModule],
	controllers: [ZonesController],
	providers: [ZonesService],
	exports: [ZonesService],
})
export class ZonesModule {}
