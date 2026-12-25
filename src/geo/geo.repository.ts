import { BadRequestException, Injectable } from '@nestjs/common';
import { generateUuidV7 } from '../common/ids.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface NearbyVehicle {
	id: string;
	licensePlate: string;
	latitude: number | null;
	longitude: number | null;
	distanceMeters: number;
}

export interface ZoneBoundary {
	id: string;
	name: string;
	slug: string;
}

@Injectable()
export class GeoRepository {
	constructor(private readonly prisma: PrismaService) {}

	/** Busca táxis num raio em metros usando o índice GiST em Vehicle.location. */
	async findVehiclesWithinRadius(
		latitude: number,
		longitude: number,
		radiusMeters: number,
		limit = 100,
	): Promise<NearbyVehicle[]> {
		return this.prisma.$queryRaw<NearbyVehicle[]>`
			SELECT
				"id",
				"licensePlate",
				"latitude",
				"longitude",
				ST_Distance(
					"location",
					ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography
				) AS "distanceMeters"
			FROM "Vehicle"
			WHERE "deletedAt" IS NULL
				AND "location" IS NOT NULL
				AND ST_DWithin(
					"location",
					ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography,
					${radiusMeters}
				)
			ORDER BY "distanceMeters" ASC
			LIMIT ${limit}
		`;
	}

	/** Táxis cuja posição actual cai dentro do polígono da zona (SRID 4326). */
	async findVehiclesInZone(zoneId: string): Promise<string[]> {
		const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
			SELECT v."id"
			FROM "Vehicle" v
			JOIN "Zone" z ON z."id" = ${zoneId}
			WHERE v."deletedAt" IS NULL
				AND z."deletedAt" IS NULL
				AND v."location" IS NOT NULL
				AND z."boundary" IS NOT NULL
				AND ST_Within(v."location"::geometry, z."boundary")
		`;
		return rows.map((row) => row.id);
	}

	/** Cria uma zona a partir de um polígono GeoJSON (SRID 4326) com validação no PostGIS. */
	async createZone(
		name: string,
		slug: string,
		city: string,
		boundaryGeoJson: string,
	): Promise<ZoneBoundary> {
		const rows = await this.prisma.$queryRaw<ZoneBoundary[]>`
			WITH candidate AS (
				SELECT ST_SetSRID(ST_GeomFromGeoJSON(${boundaryGeoJson}), 4326) AS geom
			)
			INSERT INTO "Zone" ("id", "name", "slug", "city", "type", "boundary", "createdAt", "updatedAt")
			SELECT
				${generateUuidV7()}::uuid,
				${name},
				${slug},
				${city},
				'CUSTOM'::"ZoneType",
				candidate.geom,
				NOW(),
				NOW()
			FROM candidate
			WHERE ST_IsValid(candidate.geom)
				AND GeometryType(candidate.geom) = 'POLYGON'
			RETURNING "id", "name", "slug"
		`;
		const zone = rows[0];
		if (!zone) {
			throw new BadRequestException('Invalid polygon GeoJSON');
		}
		return zone;
	}
}
