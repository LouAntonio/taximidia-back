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
	CreateVehicleBundleInput,
	CreateVehicleInput,
	ListScreensQuery,
	ListSimCardsQuery,
	ListVehiclesQuery,
	UpdateScreenInput,
	UpdateSimCardInput,
	UpdateVehicleInput,
} from './fleet.schemas.js';

type FleetResource = 'vehicles' | 'screens' | 'simCards';

@Injectable()
export class FleetService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly audit: AuditService,
	) {}

	private async orgScope(
		session: UserSession,
		resource: FleetResource = 'vehicles',
	): Promise<string[] | undefined> {
		const role = String((session.user as { role?: string }).role ?? 'USER');
		if (role === 'ADMIN' || role === 'FLEET_MANAGER') return undefined;
		if (role === 'MODERATOR') {
			if (resource === 'simCards') {
				throw new ForbiddenException('Sem acesso a SIM cards');
			}
			return undefined;
		}
		if (role === 'FINANCE') {
			throw new ForbiddenException('Sem acesso à frota');
		}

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

		const membership = await this.prisma.member.findFirst({
			where: { organizationId: orgId, userId: session.user.id },
			select: { id: true },
		});
		if (!membership) return [];
		return [orgId];
	}

	private async requirePartnerOrganization(organizationId: string) {
		const organization = await this.prisma.organization.findFirst({
			where: { id: organizationId, deletedAt: null },
			select: { id: true, type: true, suspendedAt: true },
		});
		if (!organization)
			throw new NotFoundException('Organização não encontrada');
		if (organization.suspendedAt) {
			throw new ForbiddenException('Organização suspensa');
		}
		if (organization.type !== 'FLEET_PARTNER') {
			throw new BadRequestException(
				'A viatura deve ser atribuída a uma organização parceira de frota',
			);
		}
		return organization;
	}

	async listPartnerOrganizationOptions() {
		return this.prisma.organization.findMany({
			where: {
				type: 'FLEET_PARTNER',
				deletedAt: null,
				suspendedAt: null,
			},
			select: { id: true, name: true, slug: true, type: true },
			orderBy: { name: 'asc' },
		});
	}

	async findAllVehicles(session: UserSession, query: ListVehiclesQuery = {}) {
		const orgIds = await this.orgScope(session, 'vehicles');
		return this.prisma.vehicle.findMany({
			where: {
				deletedAt: null,
				...(orgIds
					? { organizationId: { in: orgIds } }
					: query.organizationId
						? { organizationId: query.organizationId }
						: {}),
				...(query.status ? { status: query.status } : {}),
				...(query.search
					? {
							licensePlate: {
								contains: query.search,
								mode: 'insensitive' as const,
							},
						}
					: {}),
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
		if (!orgId) {
			throw new BadRequestException(
				'organizationId � obrigat�rio para registar uma viatura',
			);
		}
		await this.requirePartnerOrganization(orgId);
		if (input.simCardId) {
			const sim = await this.prisma.simCard.findFirst({
				where: { id: input.simCardId, deletedAt: null },
				select: { id: true, organizationId: true },
			});
			if (!sim) throw new NotFoundException('SIM n�o encontrado');
			if (sim.organizationId && sim.organizationId !== orgId) {
				throw new BadRequestException(
					'O SIM pertence a outra organiza��o',
				);
			}
		}

		const vehicle = await withPrismaErrors(() =>
			this.prisma.$transaction(async (tx) => {
				const created = await tx.vehicle.create({
					data: {
						id: undefined,
						licensePlate: input.licensePlate,
						status: input.status,
						organizationId: orgId,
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
							'Uma ou mais zonas n�o existem',
						);
					}
					await tx.vehicleZone.createMany({
						data: input.zoneIds.map((zoneId) => ({
							vehicleId: created.id,
							zoneId,
						})),
					});
				}
				if (input.simCardId) {
					await tx.simCard.update({
						where: { id: input.simCardId },
						data: { organizationId: orgId },
					});
				}
				return created;
			}),
		);

		await this.audit.record({
			actorUserId,
			organizationId: orgId,
			action: 'vehicle.create',
			targetType: 'Vehicle',
			targetId: vehicle.id,
			metadata: { licensePlate: vehicle.licensePlate },
		});
		return vehicle;
	}

	async createVehicleBundle(
		input: CreateVehicleBundleInput,
		actorUserId: string,
	) {
		await this.requirePartnerOrganization(input.organizationId);

		const vehicle = await withPrismaErrors(() =>
			this.prisma.$transaction(async (tx) => {
				if (input.zoneIds?.length) {
					const count = await tx.zone.count({
						where: { id: { in: input.zoneIds }, deletedAt: null },
					});
					if (count !== input.zoneIds.length) {
						throw new NotFoundException(
							'Uma ou mais zonas não existem',
						);
					}
				}

				const simCard = await tx.simCard.create({
					data: {
						iccid: input.simCard.iccid,
						phoneNumber: input.simCard.phoneNumber,
						carrier: input.simCard.carrier,
						status: input.simCard.status,
						organizationId: input.organizationId,
					},
				});
				const created = await tx.vehicle.create({
					data: {
						licensePlate: input.licensePlate,
						status: input.status,
						organizationId: input.organizationId,
						simCardId: simCard.id,
						latitude: input.latitude,
						longitude: input.longitude,
						lastSeenAt:
							input.latitude !== undefined ? new Date() : null,
					},
				});
				const screen = await tx.screen.create({
					data: {
						deviceCode: input.screen.deviceCode,
						model: input.screen.model,
						firmware: input.screen.firmware,
						status: input.screen.status,
						vehicleId: created.id,
					},
				});
				if (input.zoneIds?.length) {
					await tx.vehicleZone.createMany({
						data: input.zoneIds.map((zoneId) => ({
							vehicleId: created.id,
							zoneId,
						})),
					});
				}
				return { vehicle: created, screen, simCard };
			}),
		);

		await this.audit.record({
			actorUserId,
			organizationId: input.organizationId,
			action: 'vehicle.bundleCreated',
			targetType: 'Vehicle',
			targetId: vehicle.vehicle.id,
			metadata: {
				licensePlate: vehicle.vehicle.licensePlate,
				screenId: vehicle.screen.id,
				simCardId: vehicle.simCard.id,
			},
		});
		return this.findOneVehicle(vehicle.vehicle.id);
	}

	async updateVehicle(
		id: string,
		input: UpdateVehicleInput,
		actorUserId: string,
	) {
		const existing = await this.findOneVehicle(id);
		const { zoneIds, ...fields } = input;
		if (fields.organizationId) {
			await this.requirePartnerOrganization(fields.organizationId);
		}
		const targetOrganizationId =
			fields.organizationId !== undefined
				? fields.organizationId
				: existing.organizationId;
		if (input.simCardId) {
			const sim = await this.prisma.simCard.findFirst({
				where: { id: input.simCardId, deletedAt: null },
				select: { id: true, organizationId: true },
			});
			if (!sim) throw new NotFoundException('SIM não encontrado');
			if (
				sim.organizationId &&
				targetOrganizationId &&
				sim.organizationId !== targetOrganizationId
			) {
				throw new BadRequestException(
					'O SIM pertence a outra organização',
				);
			}
		}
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
				const linkedSimId = Object.prototype.hasOwnProperty.call(
					input,
					'simCardId',
				)
					? input.simCardId
					: existing.simCardId;
				if (linkedSimId && fields.organizationId !== undefined) {
					await tx.simCard.update({
						where: { id: linkedSimId },
						data: { organizationId: fields.organizationId },
					});
				}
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
			organizationId: targetOrganizationId ?? existing.organizationId,
			action: 'vehicle.update',
			targetType: 'Vehicle',
			targetId: id,
			metadata: {
				fields: Object.keys(fields),
				zoneIds,
				previousOrganizationId: existing.organizationId,
				organizationId: fields.organizationId,
			},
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

	async findAllSimCards(session: UserSession, query: ListSimCardsQuery = {}) {
		const orgIds = await this.orgScope(session, 'simCards');
		return this.prisma.simCard.findMany({
			where: {
				deletedAt: null,
				...(orgIds
					? { organizationId: { in: orgIds } }
					: query.organizationId
						? { organizationId: query.organizationId }
						: {}),
				...(query.status ? { status: query.status } : {}),
				...(query.search
					? {
							OR: [
								{
									iccid: {
										contains: query.search,
										mode: 'insensitive' as const,
									},
								},
								{
									phoneNumber: {
										contains: query.search,
										mode: 'insensitive' as const,
									},
								},
								{
									carrier: {
										contains: query.search,
										mode: 'insensitive' as const,
									},
								},
							],
						}
					: {}),
			},
			orderBy: { iccid: 'asc' },
		});
	}

	async findOneSimCard(id: string, session: UserSession) {
		const orgIds = await this.orgScope(session, 'simCards');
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

	async findAllScreens(session: UserSession, query: ListScreensQuery = {}) {
		const orgIds = await this.orgScope(session, 'screens');
		const scopedOrganizationIds = orgIds
			? orgIds
			: query.organizationId
				? [query.organizationId]
				: undefined;
		return this.prisma.screen.findMany({
			where: {
				deletedAt: null,
				...(scopedOrganizationIds
					? {
							vehicle: {
								organizationId: { in: scopedOrganizationIds },
							},
						}
					: {}),
				...(query.status ? { status: query.status } : {}),
				...(query.search
					? {
							OR: [
								{
									deviceCode: {
										contains: query.search,
										mode: 'insensitive' as const,
									},
								},
								{
									model: {
										contains: query.search,
										mode: 'insensitive' as const,
									},
								},
							],
						}
					: {}),
			},
			orderBy: { deviceCode: 'asc' },
		});
	}

	async findOneScreen(id: string, session: UserSession) {
		const orgIds = await this.orgScope(session, 'screens');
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
