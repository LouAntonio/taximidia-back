import { createHash, randomBytes } from 'node:crypto';
import {
	BadRequestException,
	ForbiddenException,
	Injectable,
	NotFoundException,
} from '@nestjs/common';
import type { UserSession } from '@thallesp/nestjs-better-auth';
import { AuditService } from '../audit/audit.service.js';
import { withPrismaErrors } from '../common/prisma-errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
	CreateScreenInput,
	CreateSimCardInput,
	CreateVehicleBundleInput,
	CreateVehicleInput,
	ListScreensQuery,
	ListSimCardsQuery,
	ListVehiclesQuery,
	TrackingQuery,
	TrajectoryQuery,
	UpdateScreenInput,
	UpdateSimCardInput,
	UpdateVehicleInput,
} from './fleet.schemas.js';

type FleetResource = 'vehicles' | 'screens' | 'simCards';

/**
 * Projecção pública do ecrã: `authTokenHash` nunca é seleccionado, logo nunca
 * pode aparecer numa resposta HTTP (listas, detalhes, mutações e bundles).
 */
const SCREEN_PUBLIC_SELECT: Prisma.ScreenSelect = {
	id: true,
	deviceCode: true,
	model: true,
	firmware: true,
	status: true,
	vehicleId: true,
	simCardId: true,
	width: true,
	height: true,
	hasGps: true,
	lastHeartbeatAt: true,
	lastSyncAt: true,
	lastError: true,
	freeStorageMb: true,
	brightness: true,
	temperatureC: true,
	installedAt: true,
	notes: true,
	createdAt: true,
	updatedAt: true,
	deletedAt: true,
};

const SIM_PUBLIC_SELECT: Prisma.SimCardSelect = {
	id: true,
	iccid: true,
	phoneNumber: true,
	carrier: true,
	status: true,
	organizationId: true,
	planName: true,
	monthlyDataLimitMb: true,
	dataUsedMb: true,
	planExpiresAt: true,
	lastTopUpAt: true,
	monthlyCostCents: true,
	notes: true,
	createdAt: true,
	updatedAt: true,
	deletedAt: true,
};

const VEHICLE_BASIC_SELECT: Prisma.VehicleSelect = {
	id: true,
	licensePlate: true,
	fleetCode: true,
	status: true,
	organizationId: true,
};

const SIM_CARRIERS = ['UNITEL', 'AFRICELL', 'MOVICEL', 'OTHER'] as const;

function toDate(value: string | null | undefined): Date | null | undefined {
	if (value === undefined) return undefined;
	if (value === null) return null;
	return new Date(value);
}

function normalizeCode(
	value: string | null | undefined,
): string | null | undefined {
	if (value === undefined || value === null) return value;
	return value.trim().toUpperCase();
}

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

	/**
	 * `driverPhone` é dado pessoal operacional: só staff de frota e membros
	 * da própria organização parceira o vêem. Chamadas internas sem sessão
	 * (mutações de staff) mantêm o campo.
	 */
	private canSeeDriverPhone(
		session: UserSession | undefined,
		orgIds: string[] | undefined,
	): boolean {
		if (!session) return true;
		const role = String((session.user as { role?: string }).role ?? 'USER');
		if (role === 'ADMIN' || role === 'FLEET_MANAGER') return true;
		return Array.isArray(orgIds) && orgIds.length > 0;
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
		const vehicles = await this.prisma.vehicle.findMany({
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
									licensePlate: {
										contains: query.search,
										mode: 'insensitive' as const,
									},
								},
								{
									fleetCode: {
										contains: query.search,
										mode: 'insensitive' as const,
									},
								},
							],
						}
					: {}),
			},
			include: {
				screen: {
					select: {
						...SCREEN_PUBLIC_SELECT,
						simCard: { select: SIM_PUBLIC_SELECT },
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
		if (this.canSeeDriverPhone(session, orgIds)) return vehicles;
		return vehicles.map((vehicle) => ({ ...vehicle, driverPhone: null }));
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
				screen: {
					select: {
						...SCREEN_PUBLIC_SELECT,
						simCard: { select: SIM_PUBLIC_SELECT },
					},
				},
				zones: {
					include: {
						zone: { select: { id: true, name: true, slug: true } },
					},
				},
			},
		});
		if (!vehicle) throw new NotFoundException('Viatura não encontrada');
		if (!this.canSeeDriverPhone(session, orgIds)) {
			return { ...vehicle, driverPhone: null };
		}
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
				'organizationId é obrigatório para registar uma viatura',
			);
		}
		await this.requirePartnerOrganization(orgId);

		const vehicle = await withPrismaErrors(() =>
			this.prisma.$transaction(async (tx) => {
				const created = await tx.vehicle.create({
					data: {
						id: undefined,
						licensePlate: normalizeCode(
							input.licensePlate,
						) as string,
						fleetCode: normalizeCode(input.fleetCode) ?? null,
						status: input.status,
						organizationId: orgId,
						routeLabel: input.routeLabel ?? null,
						driverName: input.driverName ?? null,
						driverPhone: input.driverPhone ?? null,
						installedAt: toDate(input.installedAt) ?? null,
						notes: input.notes ?? null,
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
						iccid: input.simCard.iccid?.trim() || null,
						phoneNumber: input.simCard.phoneNumber ?? null,
						carrier: input.simCard.carrier ?? null,
						status: input.simCard.status,
						organizationId: input.organizationId,
						planName: input.simCard.planName ?? null,
						monthlyDataLimitMb:
							input.simCard.monthlyDataLimitMb ?? null,
						planExpiresAt:
							toDate(input.simCard.planExpiresAt) ?? null,
						lastTopUpAt: toDate(input.simCard.lastTopUpAt) ?? null,
						monthlyCostCents:
							input.simCard.monthlyCostCents ?? null,
						notes: input.simCard.notes ?? null,
					},
				});
				const created = await tx.vehicle.create({
					data: {
						licensePlate: normalizeCode(
							input.licensePlate,
						) as string,
						fleetCode: normalizeCode(input.fleetCode) ?? null,
						status: input.status,
						organizationId: input.organizationId,
						routeLabel: input.routeLabel ?? null,
						driverName: input.driverName ?? null,
						driverPhone: input.driverPhone ?? null,
						installedAt: toDate(input.installedAt) ?? null,
						notes: input.notes ?? null,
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
						simCardId: simCard.id,
						width: input.screen.width,
						height: input.screen.height,
						hasGps: input.screen.hasGps,
					},
					select: SCREEN_PUBLIC_SELECT,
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
		const data: Prisma.VehicleUpdateInput = {
			...fields,
			installedAt: toDate(fields.installedAt) as never,
		};
		if (fields.licensePlate !== undefined) {
			data.licensePlate = normalizeCode(fields.licensePlate) as string;
		}
		if (fields.fleetCode !== undefined) {
			data.fleetCode = normalizeCode(fields.fleetCode) as never;
		}
		if (fields.installedAt === undefined) delete data.installedAt;
		const vehicle = await withPrismaErrors(() =>
			this.prisma.$transaction(async (tx) => {
				const updated = await tx.vehicle.update({
					where: { id },
					data: {
						...data,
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
			// Liberta deviceCode e vehicleId do ecrã sem apagar o seu histórico
			// nem o SIM que continua associado ao ecrã.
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
					...(existing.fleetCode
						? { fleetCode: `${existing.fleetCode}:deleted:${id}` }
						: {}),
				},
			});
		});
		await this.audit.record({
			actorUserId,
			organizationId: existing.organizationId,
			action: 'vehicle.softDelete',
			targetType: 'Vehicle',
			targetId: id,
			metadata: {
				releasedPlate: existing.licensePlate,
				...(existing.fleetCode
					? { releasedFleetCode: existing.fleetCode }
					: {}),
			},
		});
	}

	async findAllSimCards(session: UserSession, query: ListSimCardsQuery = {}) {
		const orgIds = await this.orgScope(session, 'simCards');
		const searchCarrier = query.search
			? (SIM_CARRIERS as readonly string[]).includes(
					query.search.trim().toUpperCase(),
				)
				? (query.search
						.trim()
						.toUpperCase() as (typeof SIM_CARRIERS)[number])
				: undefined
			: undefined;
		return this.prisma.simCard.findMany({
			where: {
				deletedAt: null,
				...(orgIds
					? { organizationId: { in: orgIds } }
					: query.organizationId
						? { organizationId: query.organizationId }
						: {}),
				...(query.status ? { status: query.status } : {}),
				...(query.carrier ? { carrier: query.carrier } : {}),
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
									planName: {
										contains: query.search,
										mode: 'insensitive' as const,
									},
								},
								...(searchCarrier
									? [{ carrier: searchCarrier }]
									: []),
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
				screen: {
					select: {
						...SCREEN_PUBLIC_SELECT,
						vehicle: { select: VEHICLE_BASIC_SELECT },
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
					iccid: input.iccid?.trim() || null,
					phoneNumber: input.phoneNumber ?? null,
					carrier: input.carrier ?? null,
					status: input.status,
					organizationId: orgId ?? null,
					planName: input.planName ?? null,
					monthlyDataLimitMb: input.monthlyDataLimitMb ?? null,
					dataUsedMb: input.dataUsedMb,
					planExpiresAt: toDate(input.planExpiresAt) ?? null,
					lastTopUpAt: toDate(input.lastTopUpAt) ?? null,
					monthlyCostCents: input.monthlyCostCents ?? null,
					notes: input.notes ?? null,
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
		const data: Prisma.SimCardUpdateInput = {
			...input,
			planExpiresAt: toDate(input.planExpiresAt) as never,
			lastTopUpAt: toDate(input.lastTopUpAt) as never,
		};
		if (input.planExpiresAt === undefined) delete data.planExpiresAt;
		if (input.lastTopUpAt === undefined) delete data.lastTopUpAt;
		if ('iccid' in input) {
			data.iccid = input.iccid?.trim() ? input.iccid.trim() : null;
		}
		const sim = await withPrismaErrors(() =>
			this.prisma.simCard.update({ where: { id }, data }),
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
			await tx.screen.updateMany({
				where: { simCardId: id },
				data: { simCardId: null },
			});
			await tx.simCard.update({
				where: { id },
				data: {
					deletedAt: new Date(),
					iccid: existing.iccid
						? `${existing.iccid}:deleted:${id}`
						: null,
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
			select: {
				...SCREEN_PUBLIC_SELECT,
				simCard: { select: SIM_PUBLIC_SELECT },
				vehicle: { select: VEHICLE_BASIC_SELECT },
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
			select: {
				...SCREEN_PUBLIC_SELECT,
				simCard: { select: SIM_PUBLIC_SELECT },
				vehicle: { select: VEHICLE_BASIC_SELECT },
			},
		});
		if (!screen) throw new NotFoundException('Ecrã não encontrado');
		return screen;
	}

	private async assertSimUsable(
		simCardId: string | null | undefined,
		organizationId: string | null | undefined,
	) {
		if (!simCardId) return;
		const sim = await this.prisma.simCard.findFirst({
			where: { id: simCardId, deletedAt: null },
			select: { id: true, organizationId: true },
		});
		if (!sim) throw new NotFoundException('SIM não encontrado');
		if (
			sim.organizationId &&
			organizationId &&
			sim.organizationId !== organizationId
		) {
			throw new BadRequestException('O SIM pertence a outra organização');
		}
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
		await this.assertSimUsable(input.simCardId, vehicle.organizationId);
		const screen = await withPrismaErrors(() =>
			this.prisma.screen.create({
				data: {
					deviceCode: input.deviceCode,
					vehicleId: input.vehicleId,
					simCardId: input.simCardId ?? null,
					model: input.model,
					firmware: input.firmware,
					status: input.status,
					width: input.width,
					height: input.height,
					hasGps: input.hasGps,
					brightness: input.brightness,
					temperatureC: input.temperatureC,
					freeStorageMb: input.freeStorageMb,
					installedAt: toDate(input.installedAt) ?? null,
					notes: input.notes,
				},
				select: {
					...SCREEN_PUBLIC_SELECT,
					simCard: { select: SIM_PUBLIC_SELECT },
				},
			}),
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
				...(input.simCardId ? { simCardId: input.simCardId } : {}),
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
			select: {
				id: true,
				vehicle: { select: { organizationId: true } },
			},
		});
		if (!existing) throw new NotFoundException('Ecrã não encontrado');
		await this.assertSimUsable(
			input.simCardId,
			existing.vehicle?.organizationId,
		);
		const data: Prisma.ScreenUpdateInput = {};
		if (input.deviceCode !== undefined) data.deviceCode = input.deviceCode;
		if (input.simCardId !== undefined) {
			data.simCard = input.simCardId
				? { connect: { id: input.simCardId } }
				: { disconnect: true };
		}
		if (input.model !== undefined) data.model = input.model;
		if (input.firmware !== undefined) data.firmware = input.firmware;
		if (input.status !== undefined) data.status = input.status;
		if (input.width !== undefined) data.width = input.width;
		if (input.height !== undefined) data.height = input.height;
		if (input.hasGps !== undefined) data.hasGps = input.hasGps;
		if (input.brightness !== undefined) data.brightness = input.brightness;
		if (input.temperatureC !== undefined)
			data.temperatureC = input.temperatureC;
		if (input.freeStorageMb !== undefined)
			data.freeStorageMb = input.freeStorageMb;
		if (input.installedAt !== undefined)
			data.installedAt = toDate(input.installedAt) as never;
		if (input.notes !== undefined) data.notes = input.notes;
		const screen = await withPrismaErrors(() =>
			this.prisma.screen.update({
				where: { id },
				data,
				select: {
					...SCREEN_PUBLIC_SELECT,
					simCard: { select: SIM_PUBLIC_SELECT },
				},
			}),
		);
		await this.audit.record({
			actorUserId,
			organizationId: existing.vehicle?.organizationId ?? null,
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
			select: {
				id: true,
				deviceCode: true,
				vehicle: { select: { organizationId: true } },
			},
		});
		if (!existing) throw new NotFoundException('Ecrã não encontrado');
		await this.prisma.screen.update({
			where: { id },
			data: {
				deletedAt: new Date(),
				deviceCode: `${existing.deviceCode}:deleted:${id}`,
				vehicleId: null,
				simCardId: null,
			},
		});
		await this.audit.record({
			actorUserId,
			organizationId: existing.vehicle?.organizationId ?? null,
			action: 'screen.softDelete',
			targetType: 'Screen',
			targetId: id,
			metadata: { releasedDeviceCode: existing.deviceCode },
		});
	}

	async listLiveTracking(session: UserSession, query: TrackingQuery) {
		const orgIds = await this.orgScope(session, 'vehicles');
		const where: Prisma.VehicleWhereInput = {
			deletedAt: null,
			...(orgIds
				? { organizationId: { in: orgIds } }
				: query.organizationId
					? { organizationId: query.organizationId }
					: {}),
			...(query.status ? { status: query.status } : {}),
			...(query.driver
				? {
						driverName: {
							contains: query.driver,
							mode: 'insensitive',
						},
					}
				: {}),
			...(query.search
				? {
						OR: [
							{
								licensePlate: {
									contains: query.search,
									mode: 'insensitive',
								},
							},
							{
								fleetCode: {
									contains: query.search,
									mode: 'insensitive',
								},
							},
							{
								driverName: {
									contains: query.search,
									mode: 'insensitive',
								},
							},
						],
					}
				: {}),
		};
		const vehicles = await this.prisma.vehicle.findMany({
			where,
			orderBy: [{ lastSeenAt: 'desc' }, { licensePlate: 'asc' }],
			select: {
				id: true,
				licensePlate: true,
				fleetCode: true,
				status: true,
				latitude: true,
				longitude: true,
				lastSeenAt: true,
				driverName: true,
				routeLabel: true,
				organizationId: true,
				organization: {
					select: { id: true, name: true, slug: true, type: true },
				},
				screen: {
					select: {
						id: true,
						status: true,
						lastHeartbeatAt: true,
						deviceCode: true,
					},
				},
			},
		});
		return vehicles.map((v) => ({
			...v,
			hasPosition: v.latitude != null && v.longitude != null,
		}));
	}

	async listTrackingDrivers(session: UserSession, organizationId?: string) {
		const orgIds = await this.orgScope(session, 'vehicles');
		const where: Prisma.VehicleWhereInput = {
			deletedAt: null,
			driverName: { not: null },
			...(orgIds
				? { organizationId: { in: orgIds } }
				: organizationId
					? { organizationId }
					: {}),
		};
		const rows = await this.prisma.vehicle.findMany({
			where,
			select: { driverName: true },
			distinct: ['driverName'],
			orderBy: { driverName: 'asc' },
			take: 200,
		});
		return rows
			.map((r) => r.driverName)
			.filter((n): n is string => Boolean(n && n.trim()));
	}

	async getVehicleTrajectory(
		id: string,
		session: UserSession,
		query: TrajectoryQuery,
	) {
		const vehicle = await this.findOneVehicle(id, session);
		const where: Prisma.GpsPositionWhereInput = { vehicleId: id };
		const gte = query.from ? (toDate(query.from) ?? undefined) : undefined;
		const lte = query.to ? (toDate(query.to) ?? undefined) : undefined;
		if (gte || lte) {
			where.recordedAt = {
				...(gte ? { gte } : {}),
				...(lte ? { lte } : {}),
			};
		}
		const total = await this.prisma.gpsPosition.count({ where });
		// downsample simples: se houver mais pontos que maxPoints, salta por passo
		const take = Math.min(total, query.maxPoints);
		const step =
			total > query.maxPoints ? Math.ceil(total / query.maxPoints) : 1;
		let positions = await this.prisma.gpsPosition.findMany({
			where,
			orderBy: { recordedAt: 'asc' },
			select: {
				id: true,
				latitude: true,
				longitude: true,
				recordedAt: true,
			},
			...(step === 1 ? { take: query.maxPoints } : {}),
		});
		if (step > 1) {
			positions = positions.filter((_, i) => i % step === 0);
		}
		const points = positions.map((p) => ({
			id: p.id,
			latitude: p.latitude,
			longitude: p.longitude,
			recordedAt: p.recordedAt,
		}));
		const start = points[0] ?? null;
		const end = points[points.length - 1] ?? null;
		return {
			vehicle: {
				id: vehicle.id,
				licensePlate: vehicle.licensePlate,
				fleetCode: vehicle.fleetCode,
				driverName: vehicle.driverName,
				status: vehicle.status,
				organizationId: vehicle.organizationId,
			},
			from: query.from ?? null,
			to: query.to ?? null,
			totalPoints: total,
			returnedPoints: points.length,
			startAt: start?.recordedAt ?? null,
			endAt: end?.recordedAt ?? null,
			points,
		};
	}

	async generateScreenDeviceToken(screenId: string, actorUserId: string) {
		const screen = await this.prisma.screen.findFirst({
			where: { id: screenId, deletedAt: null },
			select: {
				id: true,
				deviceCode: true,
				vehicleId: true,
				vehicle: { select: { organizationId: true } },
			},
		});
		if (!screen) throw new NotFoundException('Ecrã não encontrado');
		const token = randomBytes(32).toString('hex');
		const authTokenHash = createHash('sha256').update(token).digest('hex');
		await this.prisma.screen.update({
			where: { id: screenId },
			data: { authTokenHash },
		});
		await this.audit
			.record({
				actorUserId,
				organizationId: screen.vehicle?.organizationId ?? null,
				action: 'screen.deviceToken.generate',
				targetType: 'Screen',
				targetId: screenId,
				metadata: { deviceCode: screen.deviceCode },
			})
			.catch(() => undefined);
		return { screenId, deviceCode: screen.deviceCode, token };
	}

	async ingestScreenGps(input: {
		deviceCode: string;
		token: string;
		latitude: number;
		longitude: number;
		recordedAt?: string;
	}) {
		const screen = await this.prisma.screen.findFirst({
			where: { deviceCode: input.deviceCode, deletedAt: null },
			select: {
				id: true,
				deviceCode: true,
				vehicleId: true,
				authTokenHash: true,
			},
		});
		if (!screen || !screen.authTokenHash) {
			throw new ForbiddenException(
				'Credenciais de dispositivo inválidas',
			);
		}
		const hash = createHash('sha256').update(input.token).digest('hex');
		if (hash !== screen.authTokenHash) {
			throw new ForbiddenException(
				'Credenciais de dispositivo inválidas',
			);
		}
		if (!screen.vehicleId) {
			throw new BadRequestException('Ecrã sem viatura associada');
		}
		const recordedAt = toDate(input.recordedAt) ?? new Date();
		const last = await this.prisma.gpsPosition.findFirst({
			where: { vehicleId: screen.vehicleId },
			orderBy: { recordedAt: 'desc' },
			select: { recordedAt: true },
		});
		const tooSoon =
			last && recordedAt.getTime() - last.recordedAt.getTime() < 30_000;
		await this.prisma.$transaction(async (tx) => {
			await tx.vehicle.update({
				where: { id: screen.vehicleId! },
				data: {
					latitude: input.latitude,
					longitude: input.longitude,
					lastSeenAt: recordedAt,
				},
			});
			if (!tooSoon) {
				await tx.gpsPosition.create({
					data: {
						vehicleId: screen.vehicleId!,
						latitude: input.latitude,
						longitude: input.longitude,
						recordedAt,
					},
				});
			}
			await tx.screen.update({
				where: { id: screen.id },
				data: { lastHeartbeatAt: recordedAt, lastSyncAt: recordedAt },
			});
		});
		return { ok: true, recorded: !tooSoon };
	}
}
