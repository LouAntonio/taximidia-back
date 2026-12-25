import { Module } from '@nestjs/common';
import { GeoRepository } from './geo.repository.js';

@Module({
	providers: [GeoRepository],
	exports: [GeoRepository],
})
export class GeoModule {}
