import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { GeoRepository } from '../geo/geo.repository.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ZonesService } from './zones.service.js';

const ZONE_ID = '019a0000-0000-7000-8000-000000000001';
const VEHICLE_ID = '019a0000-0000-7000-8000-000000000002';

const polygon =
	'{"type":"Polygon","coordinates":[[[13.21,-8.86],[13.26,-8.86],[13.26,-8.82],[13.21,-8.82],[13.21,-8.86]]]}';

type MockModel = Record<string, jest.Mock>;
interface MockPrisma {
	$transaction: jest.Mock;
	[key: string]: jest.Mock | MockModel;
}

describe('ZonesService', () => {
	let service: ZonesService;
	let prisma: MockPrisma;
	let geo: Record<string, jest.Mock>;
	let audit: Record<string, jest.Mock>;

	const model = (name: string): MockModel => prisma[name] as MockModel;

	beforeEach(() => {
		prisma = {
			zone: {
				findMany: jest.fn().mockResolvedValue([]),
				findFirst: jest.fn().mockResolvedValue({
					id: ZONE_ID,
					name: 'Baixa de Luanda',
					slug: 'baixa-de-luanda',
					city: 'Luanda',
					deletedAt: null,
				}),
				update: jest.fn().mockResolvedValue({ id: ZONE_ID }),
			},
			vehicle: { count: jest.fn().mockResolvedValue(1) },
			vehicleZone: {
				deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
				findMany: jest.fn().mockResolvedValue([]),
				count: jest.fn().mockResolvedValue(1),
				upsert: jest.fn().mockResolvedValue({}),
			},
			$transaction: jest.fn(async (fn: (tx: unknown) => unknown) =>
				fn({
					vehicleZone: {
						deleteMany: jest.fn(),
						updateMany: jest.fn(),
						upsert: jest.fn(),
					},
					zone: { update: jest.fn() },
				}),
			),
		};
		geo = {
			insertZone: jest.fn().mockResolvedValue({
				id: ZONE_ID,
				name: 'Baixa de Luanda',
				slug: 'baixa-de-luanda',
				city: 'Luanda',
				colorHex: '#1B7F9E',
				dailyPriceCents: 450000,
				geojson: JSON.parse(polygon),
			}),
			updateZoneBoundary: jest.fn().mockResolvedValue(true),
			findVehiclesInZone: jest.fn().mockResolvedValue([VEHICLE_ID]),
		};
		audit = { record: jest.fn().mockResolvedValue(undefined) };

		service = new ZonesService(
			prisma as unknown as PrismaService,
			geo as unknown as GeoRepository,
			audit as unknown as AuditService,
		);
	});

	it('cria zona via PostGIS validado e regista AuditLog', async () => {
		const zone = await service.create(
			{
				name: 'Baixa de Luanda',
				slug: 'baixa-de-luanda',
				type: 'CUSTOM',
				city: 'Luanda',
				colorHex: '#1B7F9E',
				dailyPriceCents: 450000,
				boundaryGeoJson: polygon,
			},
			'actor-1',
		);

		expect(geo.insertZone).toHaveBeenCalledWith(
			expect.objectContaining({
				boundaryGeoJson: polygon,
				city: 'Luanda',
			}),
		);
		expect(zone.id).toBe(ZONE_ID);
		expect(audit.record).toHaveBeenCalledWith(
			expect.objectContaining({
				action: 'zone.create',
				targetId: ZONE_ID,
			}),
		);
	});

	it('rejeita polígono inválido devolvido pelo PostGIS', async () => {
		geo.updateZoneBoundary.mockResolvedValue(false);
		await expect(
			service.update(ZONE_ID, { boundaryGeoJson: polygon }, 'actor-1'),
		).rejects.toBeInstanceOf(BadRequestException);
	});

	it('soft-delete liberta o slug único e remove associações VehicleZone', async () => {
		const tx = {
			vehicleZone: { deleteMany: jest.fn() },
			zone: { update: jest.fn() },
		};
		prisma.$transaction.mockImplementation(
			async (fn: (value: unknown) => unknown) => fn(tx),
		);

		await service.remove(ZONE_ID, 'actor-1');

		expect(tx.vehicleZone.deleteMany).toHaveBeenCalledWith({
			where: { zoneId: ZONE_ID },
		});
		expect(tx.zone.update).toHaveBeenCalledWith({
			where: { id: ZONE_ID },
			data: expect.objectContaining({
				slug: `baixa-de-luanda:deleted:${ZONE_ID}`,
				deletedAt: expect.any(Date),
			}),
		});
		expect(audit.record).toHaveBeenCalledWith(
			expect.objectContaining({ action: 'zone.softDelete' }),
		);
	});

	it('atribui viaturas existentes à zona e actualiza zona primária', async () => {
		await service.assignVehicles(ZONE_ID, [VEHICLE_ID], true, 'actor-1');
		expect(model('vehicle').count).toHaveBeenCalledWith({
			where: { id: { in: [VEHICLE_ID] }, deletedAt: null },
		});
		expect(audit.record).toHaveBeenCalledWith(
			expect.objectContaining({ action: 'zone.assignVehicles' }),
		);
	});

	it('falha ao atribuir viatura inexistente', async () => {
		model('vehicle').count.mockResolvedValue(0);
		await expect(
			service.assignVehicles(ZONE_ID, [VEHICLE_ID], false, 'actor-1'),
		).rejects.toBeInstanceOf(NotFoundException);
	});

	it('devolve viaturas atribuídas e contagem PostGIS dentro do polígono', async () => {
		model('vehicleZone').findMany.mockResolvedValue([
			{
				vehicleId: VEHICLE_ID,
				zoneId: ZONE_ID,
				isPrimary: true,
				vehicle: {
					id: VEHICLE_ID,
					licensePlate: 'LD-00-AA',
					deletedAt: null,
				},
			},
		]);
		const result = (await service.getVehicles(ZONE_ID, 'ADMIN')) as {
			assigned: unknown[];
			withinPolygonCount: number;
			withinPolygonIds: string[];
		};
		expect(result.assigned).toHaveLength(1);
		expect(result.withinPolygonCount).toBe(1);
		expect(result.withinPolygonIds).toEqual([VEHICLE_ID]);
	});

	it('devolve apenas agregados a quem não tem papel privilegiado', async () => {
		const result = await service.getVehicles(ZONE_ID, 'USER');
		expect(result).toEqual({
			zoneId: ZONE_ID,
			assignedCount: 1,
			withinPolygonCount: 1,
		});
		expect(result).not.toHaveProperty('assigned');
		expect(result).not.toHaveProperty('withinPolygonIds');
	});
});
