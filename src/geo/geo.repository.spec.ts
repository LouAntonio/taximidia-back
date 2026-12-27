import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { GeoRepository } from './geo.repository.js';

const ZONE_ID = '019a0000-0000-7000-8000-0000000000ee';
const polygon =
	'{"type":"Polygon","coordinates":[[[13.21,-8.86],[13.26,-8.86],[13.26,-8.82],[13.21,-8.82],[13.21,-8.86]]]}';

describe('GeoRepository', () => {
	let repository: GeoRepository;
	let queryRaw: jest.Mock;

	beforeEach(() => {
		queryRaw = jest.fn();
		repository = new GeoRepository({
			$queryRaw: queryRaw,
		} as unknown as PrismaService);
	});

	const sqlOf = (call: unknown[]) => (call[0] as string[]).join(' ');
	const valuesOf = (call: unknown[]) => call.slice(1);

	it('findVehiclesWithinRadius parametriza ponto, raio e limite', async () => {
		queryRaw.mockResolvedValue([
			{ id: 'v1', licensePlate: 'LD-1', distanceMeters: 42 },
		]);
		const rows = await repository.findVehiclesWithinRadius(
			-8.839,
			13.289,
			5000,
			25,
		);
		expect(rows).toHaveLength(1);
		const call = queryRaw.mock.calls[0];
		expect(sqlOf(call)).toContain('ST_DWithin');
		expect(valuesOf(call)).toEqual(
			expect.arrayContaining([13.289, -8.839, 5000, 25]),
		);
	});

	it('findVehiclesInZone devolve apenas os ids', async () => {
		queryRaw.mockResolvedValue([{ id: 'v1' }, { id: 'v2' }]);
		await expect(repository.findVehiclesInZone(ZONE_ID)).resolves.toEqual([
			'v1',
			'v2',
		]);
		const call = queryRaw.mock.calls[0];
		expect(sqlOf(call)).toContain('ST_Within');
		expect(valuesOf(call)).toContain(ZONE_ID);
	});

	it('createZone devolve a zona inserida e rejeita polígono inválido', async () => {
		queryRaw.mockResolvedValue([
			{ id: ZONE_ID, name: 'Baixa', slug: 'baixa' },
		]);
		const zone = await repository.createZone(
			'Baixa',
			'baixa',
			'Luanda',
			polygon,
		);
		expect(zone).toEqual(
			expect.objectContaining({ id: ZONE_ID, slug: 'baixa' }),
		);
		expect(valuesOf(queryRaw.mock.calls[0])).toEqual(
			expect.arrayContaining(['Baixa', 'baixa', 'Luanda', polygon]),
		);

		queryRaw.mockResolvedValue([]);
		await expect(
			repository.createZone('X', 'x', 'Luanda', '{}'),
		).rejects.toBeInstanceOf(BadRequestException);
	});

	it('insertZone usa os parâmetros completos com defaults', async () => {
		queryRaw.mockResolvedValue([
			{ id: ZONE_ID, name: 'Baixa', slug: 'baixa', city: 'Luanda' },
		]);
		const zone = await repository.insertZone({
			name: 'Baixa',
			slug: 'baixa',
			boundaryGeoJson: polygon,
		});
		expect(zone.id).toBe(ZONE_ID);
		expect(valuesOf(queryRaw.mock.calls[0])).toEqual(
			expect.arrayContaining([
				'Baixa',
				'baixa',
				'CUSTOM',
				'Luanda',
				polygon,
			]),
		);
	});

	it('updateZoneBoundary devolve true só quando uma linha é actualizada', async () => {
		queryRaw.mockResolvedValue([{ id: ZONE_ID }]);
		await expect(
			repository.updateZoneBoundary(ZONE_ID, polygon),
		).resolves.toBe(true);

		queryRaw.mockResolvedValue([]);
		await expect(
			repository.updateZoneBoundary(ZONE_ID, polygon),
		).resolves.toBe(false);
	});
});
