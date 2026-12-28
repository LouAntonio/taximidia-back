import {
	BadRequestException,
	ForbiddenException,
	Injectable,
	NotFoundException,
} from '@nestjs/common';
import type { UserSession } from '@thallesp/nestjs-better-auth';
import { AuditService } from '../audit/audit.service.js';
import { withPrismaErrors } from '../common/prisma-errors.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
	CreateScreenInput,
	CreateSimCardInput,
	CreateVehicleInput,
	UpdateScreenInput,
	UpdateSimCardInput,
	UpdateVehicleInput,
} from './fleet.schemas.js';

const STAFF_ROLES = new Set(['ADMIN', 'FLEET_MANAGER', 'MODERATOR', 'FINANCE']);

@Injectable()
export class FleetService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly audit: AuditService,
	) {}

	private async orgScope(
		session: UserSession,
	): Promise<string[] | undefined> {
		const role = String((session.user as { role?: string }).role ?? 'USER');
		if (STAFF_ROLES.has(role)) return undefined;
		const orgId = session.session?.activeOrganizationId;
		if (!orgId) return [];
		const organization = await this.prisma.organization.findUnique({
			where: { id: orgId },
			select: { type: true, deletedAt: true, suspendedAt: true },
		});
		if (
			organization &&
			!organization.deletedAt &&
			organization.suspendedAt
		) {
			throw new ForbiddenException('Organização suspensa');
		}
		if (organization?.type === 'ADVERTISER') {
			throw new ForbiddenException(
				'A frota é acessível apenas a organizações FLEET_PARTNER e staff',
			);
		}
		if (!organization || organization.deletedAt) return [];
		return [orgId];
	}

	async findAllVehicles(session: UserSession) {
		const orgIds = await this.orgScope(session);
		return this.prisma.vehicle.findMany({
			where: {
				deletedAt: null,
				...(orgIds ? { organizationId: { in: orgIds } } : {}),
			},
			include: {
				simCard: {
					select: {
						id: true,
						iccid: true,
						carrier: true,
						status: true,
					},
				},
				screen: {
					select: {
						id: true,
						deviceCode: true,
						model: true,
						status: true,
					},
				},
				zones: {
					include: {
						zone: { select: { id: true, name: true, slug: true } },
					},
				},
			},
			orderBy: { licensePlate: 'asc' },
		});
	}

	async findOneVehicle(id: string, session?: UserSession) {
		const orgIds = session ? await this.orgScope(session) : undefined;
		const vehicle = await this.prisma.vehicle.findFirst({
			where: {
				id,
				deletedAt: null,
				...(orgIds ? { organizationId: { in: orgIds } } : {}),
			},
			include: {
				simCard: true,
				screen: true,
				zones: {
					include: {
						zone: { select: { id: true, name: true, slug: true } },
					},
				},
			},
		});
		if (!vehicle) throw new NotFoundException('Viatura não encontrada');
		return vehicle;
	}

	async createVehicle(
		input: CreateVehicleInput,
		actorUserId: string,
		organizationId?: string,
	) {
		const orgId = input.organizationId ?? organizationId;
		if (orgId) {
			const org = await this.prisma.organization.findFirst({
				where: { id: orgId, deletedAt: null },
				select: { id: true, suspendedAt: true },
			});
			if (!org) throw new NotFoundException('Organização não encontrada');
			if (org.suspendedAt)
				throw new ForbiddenException('Organização suspensa');
		}
		if (input.simCardId) {
			const sim = await this.prisma.simCard.findFirst({
				where: { id: input.simCardId, deletedAt: null },
			});
			if (!sim) throw new NotFoundException('SIM não encontrado');
		}

		const vehicle = await withPrismaErrors(() =>
			this.prisma.$transaction(async (tx) => {
				const created = await tx.vehicle.create({
					data: {
						id: undefined,
						licensePlate: input.licensePlate,
						status: input.status,
						organizationId: orgId ?? null,
						simCardId: input.simCardId ?? null,
						latitude: input.latitude,
						longitude: input.longitude,
						lastSeenAt:
							input.latitude !== undefined ? new Date() : null,
					},
				});
				if (input.zoneIds?.length) {
					const count = await tx.zone.count({
						where: { id: { in: input.zoneIds }, deletedAt: null },
					});
					if (count !== input.zoneIds.length) {
						throw new NotFoundException(
							'Uma ou mais zonas não existem',
						);
					}
					await tx.vehicleZone.createMany({
						data: input.zoneIds.map((zoneId) => ({
							vehicleId: created.id,
							zoneId,
						})),
					});
				}
				return created;
			}),
		);

		await this.audit.record({
			actorUserId,
			organizationId: orgId ?? null,
			action: 'vehicle.create',
			targetType: 'Vehicle',
			targetId: vehicle.id,
			metadata: { licensePlate: vehicle.licensePlate },
		});
		return vehicle;
	}

	async updateVehicle(
		id: string,
		input: UpdateVehicleInput,
		actorUserId: string,
	) {
		const existing = await this.findOneVehicle(id);
		if (input.simCardId) {
			const sim = await this.prisma.simCard.findFirst({
				where: { id: input.simCardId, deletedAt: null },
			});
			if (!sim) throw new NotFoundException('SIM não encontrado');
		}
		const { zoneIds, ...fields } = input;
		const vehicle = await withPrismaErrors(() =>
			this.prisma.$transaction(async (tx) => {
				const updated = await tx.vehicle.update({
					where: { id },
					data: {
						...fields,
						...(input.latitude !== undefined ||
						input.longitude !== undefined
							? { lastSeenAt: new Date() }
							: {}),
					},
				});
				if (zoneIds) {
					await tx.vehicleZone.deleteMany({
						where: { vehicleId: id },
					});
					if (zoneIds.length) {
						const count = await tx.zone.count({
							where: { id: { in: zoneIds }, deletedAt: null },
						});
						if (count !== zoneIds.length) {
							throw new NotFoundException(
								'Uma ou mais zonas não existem',
							);
						}
						await tx.vehicleZone.createMany({
							data: zoneIds.map((zoneId) => ({
								vehicleId: id,
								zoneId,
							})),
						});
					}
				}
				return updated;
			}),
		);
		await this.audit.record({
			actorUserId,
			organizationId: existing.organizationId,
			action: 'vehicle.update',
			targetType: 'Vehicle',
			targetId: id,
			metadata: { fields: Object.keys(fields), zoneIds },
		});
		return vehicle;
	}

	async updateGps(
		id: string,
		input: { latitude: number; longitude: number; recordPosition: boolean },
		actorUserId: string,
	) {
		const existing = await this.findOneVehicle(id);
		await this.prisma.$transaction(async (tx) => {
			await tx.vehicle.update({
				where: { id },
				data: {
					latitude: input.latitude,
					longitude: input.longitude,
					lastSeenAt: new Date(),
				},
			});
			if (input.recordPosition) {
				await tx.gpsPosition.create({
					data: {
						vehicleId: id,
						latitude: input.latitude,
						longitude: input.longitude,
					},
				});
			}
		});
		await this.audit.record({
			actorUserId,
			organizationId: existing.organizationId,
			action: 'vehicle.gps',
			targetType: 'Vehicle',
			targetId: id,
			metadata: {
				latitude: input.latitude,
				longitude: input.longitude,
				recorded: input.recordPosition,
			},
		});
		return { id, ...input };
	}

	async softDeleteVehicle(id: string, actorUserId: string): Promise<void> {
		const existing = await this.findOneVehicle(id);
		await this.prisma.$transaction(async (tx) => {
			await tx.vehicleZone.deleteMany({ where: { vehicleId: id } });
			// Liberta deviceCode e vehicleId do ecrã sem apagar o seu histórico.
			await tx.screen.updateMany({
				where: { vehicleId: id },
				data: {
					vehicleId: null,
					deviceCode: { set: `pending-delete:${id}` },
				},
			});
			await tx.screen.updateMany({
				where: { deviceCode: `pending-delete:${id}` },
				data: {
					deviceCode: `${existing.screen?.deviceCode ?? 'screen'}:deleted:${id}`,
				},
			});
			await tx.vehicle.update({
				where: { id },
				data: {
					deletedAt: new Date(),
					licensePlate: `${existing.licensePlate}:deleted:${id}`,
					simCardId: null,
				},
			});
		});
		await this.audit.record({
			actorUserId,
			organizationId: existing.organizationId,
			action: 'vehicle.softDelete',
			targetType: 'Vehicle',
			targetId: id,
			metadata: { releasedPlate: existing.licensePlate },
		});
	}

	async findAllSimCards(session: UserSession) {
		const orgIds = await this.orgScope(session);
		return this.prisma.simCard.findMany({
			where: {
				deletedAt: null,
				...(orgIds ? { organizationId: { in: orgIds } } : {}),
			},
			orderBy: { iccid: 'asc' },
		});
	}

	async findOneSimCard(id: string, session: UserSession) {
		const orgIds = await this.orgScope(session);
		const simCard = await this.prisma.simCard.findFirst({
			where: {
				id,
				deletedAt: null,
				...(orgIds ? { organizationId: { in: orgIds } } : {}),
			},
			include: {
				organization: {
					select: { id: true, name: true, slug: true, type: true },
				},
				vehicle: {
					select: {
						id: true,
						licensePlate: true,
						status: true,
						organizationId: true,
					},
				},
			},
		});
		if (!simCard) throw new NotFoundException('SIM não encontrado');
		return simCard;
	}

	async createSimCard(
		input: CreateSimCardInput,
		actorUserId: string,
		organizationId?: string,
	) {
		const orgId = input.organizationId ?? organizationId;
		if (orgId) {
			const org = await this.prisma.organization.findFirst({
				where: { id: orgId, deletedAt: null },
				select: { id: true, suspendedAt: true },
			});
			if (!org) throw new NotFoundException('Organização não encontrada');
			if (org.suspendedAt)
				throw new ForbiddenException('Organização suspensa');
		}
		const sim = await withPrismaErrors(() =>
			this.prisma.simCard.create({
				data: {
					iccid: input.iccid,
					phoneNumber: input.phoneNumber,
					carrier: input.carrier,
					status: input.status,
					organizationId: orgId ?? null,
				},
			}),
		);
		await this.audit.record({
			actorUserId,
			organizationId: sim.organizationId,
			action: 'simCard.create',
			targetType: 'SimCard',
			targetId: sim.id,
			metadata: { iccid: sim.iccid },
		});
		return sim;
	}

	async updateSimCard(
		id: string,
		input: UpdateSimCardInput,
		actorUserId: string,
	) {
		const existing = await this.prisma.simCard.findFirst({
			where: { id, deletedAt: null },
		});
		if (!existing) throw new NotFoundException('SIM não encontrado');
		const sim = await withPrismaErrors(() =>
			this.prisma.simCard.update({ where: { id }, data: input }),
		);
		await this.audit.record({
			actorUserId,
			organizationId: sim.organizationId,
			action: 'simCard.update',
			targetType: 'SimCard',
			targetId: id,
			metadata: { fields: Object.keys(input) },
		});
		return sim;
	}

	async softDeleteSimCard(id: string, actorUserId: string): Promise<void> {
		const existing = await this.prisma.simCard.findFirst({
			where: { id, deletedAt: null },
		});
		if (!existing) throw new NotFoundException('SIM não encontrado');
		await this.prisma.$transaction(async (tx) => {
			await tx.vehicle.updateMany({
				where: { simCardId: id },
				data: { simCardId: null },
			});
			await tx.simCard.update({
				where: { id },
				data: {
					deletedAt: new Date(),
					iccid: `${existing.iccid}:deleted:${id}`,
					phoneNumber: null,
				},
			});
		});
		await this.audit.record({
			actorUserId,
			organizationId: existing.organizationId,
			action: 'simCard.softDelete',
			targetType: 'SimCard',
			targetId: id,
			metadata: { releasedIccid: existing.iccid },
		});
	}

	async findAllScreens(session: UserSession) {
		const orgIds = await this.orgScope(session);
		return this.prisma.screen.findMany({
			where: {
				deletedAt: null,
				...(orgIds
					? { vehicle: { organizationId: { in: orgIds } } }
					: {}),
			},
			orderBy: { deviceCode: 'asc' },
		});
	}

	async findOneScreen(id: string, session: UserSession) {
		const orgIds = await this.orgScope(session);
		const screen = await this.prisma.screen.findFirst({
			where: {
				id,
				deletedAt: null,
				...(orgIds
					? { vehicle: { organizationId: { in: orgIds } } }
					: {}),
			},
			include: {
				vehicle: {
					select: {
						id: true,
						licensePlate: true,
						status: true,
						organizationId: true,
						simCard: {
							select: {
								id: true,
								iccid: true,
								phoneNumber: true,
								status: true,
							},
						},
					},
				},
			},
		});
		if (!screen) throw new NotFoundException('Ecrã não encontrado');
		return screen;
	}

	async createScreen(input: CreateScreenInput, actorUserId: string) {
		const vehicle = await this.prisma.vehicle.findFirst({
			where: { id: input.vehicleId, deletedAt: null },
			select: {
				id: true,
				organizationId: true,
				screen: { select: { id: true } },
			},
		});
		if (!vehicle) throw new NotFoundException('Viatura não encontrada');
		if (vehicle.screen) {
			throw new BadRequestException(
				'Viatura já possui um ecrã associado',
			);
		}
		const screen = await withPrismaErrors(() =>
			this.prisma.screen.create({ data: input }),
		);
		await this.audit.record({
			actorUserId,
			organizationId: vehicle.organizationId,
			action: 'screen.create',
			targetType: 'Screen',
			targetId: screen.id,
			metadata: {
				deviceCode: screen.deviceCode,
				vehicleId: screen.vehicleId,
			},
		});
		return screen;
	}

	async updateScreen(
		id: string,
		input: UpdateScreenInput,
		actorUserId: string,
	) {
		const existing = await this.prisma.screen.findFirst({
			where: { id, deletedAt: null },
		});
		if (!existing) throw new NotFoundException('Ecrã não encontrado');
		const screen = await withPrismaErrors(() =>
			this.prisma.screen.update({ where: { id }, data: input }),
		);
		await this.audit.record({
			actorUserId,
			action: 'screen.update',
			targetType: 'Screen',
			targetId: id,
			metadata: { fields: Object.keys(input) },
		});
		return screen;
	}

	async softDeleteScreen(id: string, actorUserId: string): Promise<void> {
		const existing = await this.prisma.screen.findFirst({
			where: { id, deletedAt: null },
		});
		if (!existing) throw new NotFoundException('Ecrã não encontrado');
		await this.prisma.screen.update({
			where: { id },
			data: {
				deletedAt: new Date(),
				deviceCode: `${existing.deviceCode}:deleted:${id}`,
				vehicleId: null,
			},
		});
		await this.audit.record({
			actorUserId,
			action: 'screen.softDelete',
			targetType: 'Screen',
			targetId: id,
			metadata: { releasedDeviceCode: existing.deviceCode },
		});
	}
}
