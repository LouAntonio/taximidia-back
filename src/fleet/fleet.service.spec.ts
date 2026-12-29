import {
	BadRequestException,
	ForbiddenException,
	NotFoundException,
} from '@nestjs/common';
import type { UserSession } from '@thallesp/nestjs-better-auth';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { FleetService } from './fleet.service.js';

const VEHICLE_ID = '019a0000-0000-7000-8000-000000000010';
const SCREEN_ID = '019a0000-0000-7000-8000-000000000011';
const SIM_ID = '019a0000-0000-7000-8000-000000000012';

type MockModel = Record<string, jest.Mock>;
interface MockPrisma {
	$transaction: jest.Mock;
	[key: string]: jest.Mock | MockModel;
}

describe('FleetService', () => {
	let service: FleetService;
	let prisma: MockPrisma;
	let audit: Record<string, jest.Mock>;

	const model = (name: string): MockModel => prisma[name] as MockModel;

	beforeEach(() => {
		audit = { record: jest.fn().mockResolvedValue(undefined) };
		prisma = {
			vehicle: {
				findMany: jest.fn().mockResolvedValue([]),
				findFirst: jest.fn().mockResolvedValue({
					id: VEHICLE_ID,
					licensePlate: 'LD-00-AA',
					fleetCode: 'TX-001',
					organizationId: 'org-1',
					screen: { id: SCREEN_ID, deviceCode: 'HUIDU-DEMO-001' },
				}),
				update: jest.fn().mockResolvedValue({ id: VEHICLE_ID }),
				updateMany: jest.fn().mockResolvedValue({ count: 1 }),
				create: jest.fn().mockResolvedValue({
					id: VEHICLE_ID,
					licensePlate: 'LD-00-AA',
				}),
				count: jest.fn().mockResolvedValue(0),
			},
			simCard: {
				findMany: jest.fn().mockResolvedValue([]),
				findFirst: jest.fn().mockResolvedValue({
					id: SIM_ID,
					iccid: '8935010000000000001',
					organizationId: 'org-1',
				}),
				update: jest.fn().mockResolvedValue({ id: SIM_ID }),
				create: jest.fn().mockResolvedValue({ id: SIM_ID }),
			},
			screen: {
				findMany: jest.fn().mockResolvedValue([]),
				findFirst: jest.fn().mockResolvedValue({
					id: SCREEN_ID,
					deviceCode: 'HUIDU-DEMO-001',
					vehicleId: VEHICLE_ID,
				}),
				update: jest.fn().mockResolvedValue({ id: SCREEN_ID }),
				updateMany: jest.fn().mockResolvedValue({ count: 1 }),
				create: jest.fn().mockResolvedValue({ id: SCREEN_ID }),
			},
			zone: { count: jest.fn().mockResolvedValue(0) },
			vehicleZone: { deleteMany: jest.fn(), createMany: jest.fn() },
			gpsPosition: { create: jest.fn() },
			organization: {
				findUnique: jest.fn().mockResolvedValue({
					type: 'FLEET_PARTNER',
					deletedAt: null,
					suspendedAt: null,
				}),
				findFirst: jest.fn(),
				findMany: jest.fn(),
			},
			member: {
				findFirst: jest.fn().mockResolvedValue({ id: 'm1' }),
			},
			$transaction: jest.fn(async (fn: (tx: unknown) => unknown) =>
				fn({
					vehicleZone: {
						deleteMany: jest.fn(),
						createMany: jest.fn(),
					},
					vehicle: {
						create: jest.fn().mockResolvedValue({ id: VEHICLE_ID }),
						update: jest.fn(),
					},
					screen: { updateMany: jest.fn() },
					simCard: { update: jest.fn() },
					gpsPosition: { create: jest.fn() },
					zone: { count: jest.fn().mockResolvedValue(0) },
				}),
			),
		};

		service = new FleetService(
			prisma as unknown as PrismaService,
			audit as unknown as AuditService,
		);
	});

	it('scope os resultados à organização activa para utilizadores não-staff', async () => {
		await service.findAllVehicles({
			user: { id: 'u1', role: 'USER' },
			session: { activeOrganizationId: 'org-1' },
		} as unknown as UserSession);
		expect(model('vehicle').findMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: expect.objectContaining({
					organizationId: { in: ['org-1'] },
				}),
			}),
		);
	});

	it('bloqueia organizações ADVERTISER no acesso à frota', async () => {
		model('organization').findUnique.mockResolvedValueOnce({
			type: 'ADVERTISER',
			deletedAt: null,
		});
		await expect(
			service.findAllVehicles({
				user: { id: 'u1', role: 'USER' },
				session: { activeOrganizationId: 'org-adv' },
			} as unknown as UserSession),
		).rejects.toBeInstanceOf(ForbiddenException);
	});

	it('findOneVehicle aplica o scope da organização activa', async () => {
		model('organization').findUnique.mockResolvedValueOnce({
			type: 'FLEET_PARTNER',
			deletedAt: null,
		});
		await service.findOneVehicle(VEHICLE_ID, {
			user: { id: 'u1', role: 'USER' },
			session: { activeOrganizationId: 'org-1' },
		} as unknown as UserSession);
		expect(model('vehicle').findFirst).toHaveBeenCalledWith(
			expect.objectContaining({
				where: expect.objectContaining({
					id: VEHICLE_ID,
					organizationId: { in: ['org-1'] },
				}),
			}),
		);
	});

	it('soft-delete de viatura liberta placa e fleetCode mas não toca no SIM do ecrã', async () => {
		const tx = {
			vehicleZone: { deleteMany: jest.fn() },
			screen: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
			vehicle: { update: jest.fn().mockResolvedValue({}) },
		};
		prisma.$transaction.mockImplementation(
			async (fn: (value: unknown) => unknown) => fn(tx),
		);

		await service.softDeleteVehicle(VEHICLE_ID, 'actor-1');

		expect(tx.vehicleZone.deleteMany).toHaveBeenCalledWith({
			where: { vehicleId: VEHICLE_ID },
		});
		expect(tx.screen.updateMany).toHaveBeenCalledWith({
			where: { vehicleId: VEHICLE_ID },
			data: {
				vehicleId: null,
				deviceCode: { set: `pending-delete:${VEHICLE_ID}` },
			},
		});
		expect(tx.screen.updateMany).toHaveBeenCalledWith({
			where: { deviceCode: `pending-delete:${VEHICLE_ID}` },
			data: {
				deviceCode: `HUIDU-DEMO-001:deleted:${VEHICLE_ID}`,
			},
		});
		expect(tx.vehicle.update).toHaveBeenCalledWith({
			where: { id: VEHICLE_ID },
			data: expect.objectContaining({
				licensePlate: `LD-00-AA:deleted:${VEHICLE_ID}`,
				fleetCode: `TX-001:deleted:${VEHICLE_ID}`,
				deletedAt: expect.any(Date),
			}),
		});
		expect(tx.vehicle.update.mock.calls[0][0].data).not.toHaveProperty(
			'simCardId',
		);
		expect(audit.record).toHaveBeenCalledWith(
			expect.objectContaining({ action: 'vehicle.softDelete' }),
		);
	});

	it('soft-delete de SIM liberta ICCID e desassocia ecrãs (não viaturas)', async () => {
		const tx = {
			screen: { updateMany: jest.fn() },
			simCard: { update: jest.fn() },
		};
		prisma.$transaction.mockImplementation(
			async (fn: (value: unknown) => unknown) => fn(tx),
		);

		await service.softDeleteSimCard(SIM_ID, 'actor-1');

		expect(tx.screen.updateMany).toHaveBeenCalledWith({
			where: { simCardId: SIM_ID },
			data: { simCardId: null },
		});
		expect(tx.simCard.update).toHaveBeenCalledWith({
			where: { id: SIM_ID },
			data: expect.objectContaining({
				iccid: `8935010000000000001:deleted:${SIM_ID}`,
			}),
		});
	});

	it('soft-delete de ecrã liberta deviceCode e vehicleId', async () => {
		await service.softDeleteScreen(SCREEN_ID, 'actor-1');
		expect(model('screen').update).toHaveBeenCalledWith({
			where: { id: SCREEN_ID },
			data: expect.objectContaining({
				deviceCode: `HUIDU-DEMO-001:deleted:${SCREEN_ID}`,
				vehicleId: null,
				simCardId: null,
			}),
		});
	});

	it('impede associar dois ecrãs à mesma viatura', async () => {
		model('vehicle').findFirst.mockResolvedValue({
			id: VEHICLE_ID,
			screen: { id: SCREEN_ID },
		});
		await expect(
			service.createScreen(
				{
					deviceCode: 'HUIDU-DEMO-002',
					vehicleId: VEHICLE_ID,
					status: 'OFFLINE',
				},
				'actor-1',
			),
		).rejects.toBeInstanceOf(BadRequestException);
	});

	it('falha ao actualizar viatura inexistente', async () => {
		model('vehicle').findFirst.mockResolvedValue(null);
		await expect(
			service.updateVehicle(VEHICLE_ID, { status: 'ACTIVE' }, 'actor-1'),
		).rejects.toBeInstanceOf(NotFoundException);
	});

	it('bloqueia organizações suspensas no acesso à frota', async () => {
		model('organization').findUnique.mockResolvedValueOnce({
			type: 'FLEET_PARTNER',
			deletedAt: null,
			suspendedAt: new Date(),
		});
		await expect(
			service.findAllVehicles({
				user: { id: 'u1', role: 'USER' },
				session: { activeOrganizationId: 'org-1' },
			} as unknown as UserSession),
		).rejects.toThrow('Organização suspensa');
	});

	it('updateVehicle já não consulta nem grava SIM', async () => {
		const tx = {
			vehicle: {
				update: jest.fn().mockResolvedValue({ id: VEHICLE_ID }),
			},
			vehicleZone: { deleteMany: jest.fn(), createMany: jest.fn() },
			zone: { count: jest.fn() },
		};
		prisma.$transaction.mockImplementation(
			async (fn: (value: unknown) => unknown) => fn(tx),
		);

		await service.updateVehicle(
			VEHICLE_ID,
			{ licensePlate: ' ld-99-zz ', fleetCode: ' tx-099 ' },
			'actor-1',
		);

		expect(model('simCard').findFirst).not.toHaveBeenCalled();
		const data = tx.vehicle.update.mock.calls[0][0].data;
		expect(data).not.toHaveProperty('simCardId');
		expect(data.licensePlate).toBe('LD-99-ZZ');
		expect(data.fleetCode).toBe('TX-099');
	});

	it('createVehicle normaliza placa/fleetCode e não grava SIM na viatura', async () => {
		model('organization').findFirst.mockResolvedValue({
			id: 'org-1',
			type: 'FLEET_PARTNER',
			suspendedAt: null,
		});
		const created = (await service.createVehicle(
			{
				licensePlate: ' ld-00-aa ',
				fleetCode: ' tx-001 ',
				status: 'ACTIVE',
			},
			'actor-1',
			'org-1',
		)) as { id: string };
		expect(created.id).toBe(VEHICLE_ID);
		expect(model('simCard').findFirst).not.toHaveBeenCalled();
	});

	it('createScreen rejeita SIM inexistente ou apagado', async () => {
		model('vehicle').findFirst.mockResolvedValue({
			id: VEHICLE_ID,
			organizationId: 'org-1',
			screen: null,
		});
		model('simCard').findFirst.mockResolvedValueOnce(null);
		await expect(
			service.createScreen(
				{
					deviceCode: 'HUIDU-DEMO-002',
					vehicleId: VEHICLE_ID,
					simCardId: SIM_ID,
					status: 'OFFLINE',
				},
				'actor-1',
			),
		).rejects.toBeInstanceOf(NotFoundException);
		expect(model('screen').create).not.toHaveBeenCalled();
	});

	it('updateScreen rejeita SIM inexistente ou apagado', async () => {
		model('screen').findFirst.mockResolvedValueOnce({
			id: SCREEN_ID,
			vehicle: { organizationId: 'org-1' },
		});
		model('simCard').findFirst.mockResolvedValueOnce(null);
		await expect(
			service.updateScreen(SCREEN_ID, { simCardId: SIM_ID }, 'actor-1'),
		).rejects.toBeInstanceOf(NotFoundException);
		expect(model('screen').update).not.toHaveBeenCalled();
	});

	it('authTokenHash nunca é seleccionado nem gravado a partir do input', async () => {
		await service.findAllScreens({
			user: { id: 'u1', role: 'ADMIN' },
			session: {},
		} as unknown as UserSession);
		const findManyArg = model('screen').findMany.mock.calls[0][0];
		expect(JSON.stringify(findManyArg)).not.toContain('authTokenHash');
		expect(findManyArg.select.simCard).toBeDefined();

		model('vehicle').findFirst.mockResolvedValue({
			id: VEHICLE_ID,
			organizationId: 'org-1',
			screen: null,
		});
		await service.createScreen(
			{
				deviceCode: 'HUIDU-DEMO-003',
				vehicleId: VEHICLE_ID,
				status: 'OFFLINE',
				authTokenHash: 'segredo',
			} as never,
			'actor-1',
		);
		const createData = model('screen').create.mock.calls[0][0].data;
		expect(createData).not.toHaveProperty('authTokenHash');
	});

	it('updateVehicle com latitude/longitude actualiza lastSeenAt', async () => {
		const tx = {
			vehicle: {
				update: jest.fn().mockResolvedValue({ id: VEHICLE_ID }),
			},
			vehicleZone: { deleteMany: jest.fn(), createMany: jest.fn() },
			zone: { count: jest.fn() },
		};
		prisma.$transaction.mockImplementation(
			async (fn: (value: unknown) => unknown) => fn(tx),
		);

		await service.updateVehicle(
			VEHICLE_ID,
			{ latitude: -8.839, longitude: 13.289 },
			'actor-1',
		);

		expect(tx.vehicle.update).toHaveBeenCalledWith({
			where: { id: VEHICLE_ID },
			data: expect.objectContaining({
				latitude: -8.839,
				longitude: 13.289,
				lastSeenAt: expect.any(Date),
			}),
		});
	});

	it('updateVehicle sem coordenadas não toca em lastSeenAt', async () => {
		const tx = {
			vehicle: {
				update: jest.fn().mockResolvedValue({ id: VEHICLE_ID }),
			},
			vehicleZone: { deleteMany: jest.fn(), createMany: jest.fn() },
			zone: { count: jest.fn() },
		};
		prisma.$transaction.mockImplementation(
			async (fn: (value: unknown) => unknown) => fn(tx),
		);

		await service.updateVehicle(
			VEHICLE_ID,
			{ status: 'MAINTENANCE' },
			'actor-1',
		);

		expect(tx.vehicle.update.mock.calls[0][0].data).not.toHaveProperty(
			'lastSeenAt',
		);
		expect(model('simCard').findFirst).not.toHaveBeenCalled();
	});
});
