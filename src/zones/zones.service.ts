import {
	BadRequestException,
	Injectable,
	NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { GeoRepository } from '../geo/geo.repository.js';
import { withPrismaErrors } from '../common/prisma-errors.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateZoneInput, UpdateZoneInput } from './zones.schemas.js';

@Injectable()
export class ZonesService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly geo: GeoRepository,
		private readonly audit: AuditService,
	) {}

	async findAll(city?: string) {
		return this.prisma.zone.findMany({
			where: { deletedAt: null, ...(city ? { city } : {}) },
			include: {
				_count: { select: { vehicles: true, campaigns: true } },
			},
			orderBy: { name: 'asc' },
		});
	}

	async findOne(id: string) {
		const zone = await this.prisma.zone.findFirst({
			where: { id, deletedAt: null },
			include: {
				_count: { select: { vehicles: true, campaigns: true } },
			},
		});
		if (!zone) throw new NotFoundException('Zona não encontrada');
		return zone;
	}

	async create(input: CreateZoneInput, actorUserId: string) {
		const zone = await withPrismaErrors(() =>
			this.geo.insertZone({
				name: input.name,
				slug: input.slug,
				type: input.type,
				city: input.city,
				colorHex: input.colorHex,
				dailyPriceCents: input.dailyPriceCents,
				boundaryGeoJson: input.boundaryGeoJson,
			}),
		);
		await this.audit.record({
			actorUserId,
			action: 'zone.create',
			targetType: 'Zone',
			targetId: zone.id,
			metadata: { slug: zone.slug, city: zone.city },
		});
		return zone;
	}

	async update(id: string, input: UpdateZoneInput, actorUserId: string) {
		await this.findOne(id);
		if (input.boundaryGeoJson) {
			const valid = await this.geo.updateZoneBoundary(
				id,
				input.boundaryGeoJson,
			);
			if (!valid) {
				throw new BadRequestException('Invalid polygon GeoJSON');
			}
		}
		const { boundaryGeoJson: _ignored, ...fields } = input;
		const zone = await withPrismaErrors(() =>
			this.prisma.zone.update({
				where: { id },
				data: fields,
			}),
		);
		await this.audit.record({
			actorUserId,
			action: 'zone.update',
			targetType: 'Zone',
			targetId: id,
			metadata: {
				fields: Object.keys(fields),
				polygon: Boolean(input.boundaryGeoJson),
			},
		});
		return zone;
	}

	async remove(id: string, actorUserId: string): Promise<void> {
		const zone = await this.findOne(id);
		await this.prisma.$transaction(async (tx) => {
			await tx.vehicleZone.deleteMany({ where: { zoneId: id } });
			await tx.zone.update({
				where: { id },
				data: {
					deletedAt: new Date(),
					slug: `${zone.slug}:deleted:${id}`,
				},
			});
		});
		await this.audit.record({
			actorUserId,
			action: 'zone.softDelete',
			targetType: 'Zone',
			targetId: id,
			metadata: { releasedSlug: zone.slug },
		});
	}

	async assignVehicles(
		zoneId: string,
		vehicleIds: string[],
		isPrimary: boolean | undefined,
		actorUserId: string,
	) {
		await this.findOne(zoneId);
		const found = await this.prisma.vehicle.count({
			where: { id: { in: vehicleIds }, deletedAt: null },
		});
		if (found !== vehicleIds.length) {
			throw new NotFoundException('Uma ou mais viaturas não existem');
		}

		await this.prisma.$transaction(async (tx) => {
			if (isPrimary) {
				await tx.vehicleZone.updateMany({
					where: { vehicleId: { in: vehicleIds }, isPrimary: true },
					data: { isPrimary: false },
				});
			}
			for (const vehicleId of vehicleIds) {
				await tx.vehicleZone.upsert({
					where: { vehicleId_zoneId: { vehicleId, zoneId } },
					update: isPrimary === undefined ? {} : { isPrimary },
					create: {
						vehicleId,
						zoneId,
						isPrimary: isPrimary ?? false,
					},
				});
			}
		});

		await this.audit.record({
			actorUserId,
			action: 'zone.assignVehicles',
			targetType: 'Zone',
			targetId: zoneId,
			metadata: { vehicleIds, isPrimary },
		});
		return { zoneId, assigned: vehicleIds.length };
	}

	async unassignVehicle(
		zoneId: string,
		vehicleId: string,
		actorUserId: string,
	): Promise<void> {
		await this.prisma.vehicleZone.deleteMany({
			where: { zoneId, vehicleId },
		});
		await this.audit.record({
			actorUserId,
			action: 'zone.unassignVehicle',
			targetType: 'Zone',
			targetId: zoneId,
			metadata: { vehicleId },
		});
	}

	/** Viaturas atribuídas à zona e viaturas actualmente dentro do polígono (PostGIS). */
	async getVehicles(zoneId: string, role = 'USER') {
		await this.findOne(zoneId);
		const withinIds = await this.geo.findVehiclesInZone(zoneId);
		const privileged = ['ADMIN', 'FLEET_MANAGER', 'MODERATOR'].includes(
			role,
		);
		if (!privileged) {
			// Sem matrículas/GPS: anunciantes e restantes só veem agregados.
			const assignedCount = await this.prisma.vehicleZone.count({
				where: { zoneId, vehicle: { deletedAt: null } },
			});
			return {
				zoneId,
				assignedCount,
				withinPolygonCount: withinIds.length,
			};
		}
		const assigned = await this.prisma.vehicleZone.findMany({
			where: { zoneId },
			include: {
				vehicle: {
					select: {
						id: true,
						licensePlate: true,
						status: true,
						latitude: true,
						longitude: true,
						deletedAt: true,
					},
				},
			},
		});
		return {
			assigned: assigned.filter((row) => row.vehicle.deletedAt === null),
			withinPolygonCount: withinIds.length,
			withinPolygonIds: withinIds,
		};
	}
}
