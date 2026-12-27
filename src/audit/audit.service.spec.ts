import { requestIdStorage } from '../common/request-context.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from './audit.service.js';

describe('AuditService', () => {
	let service: AuditService;
	let create: jest.Mock;

	beforeEach(() => {
		create = jest.fn().mockResolvedValue(undefined);
		service = new AuditService({
			auditLog: { create },
		} as unknown as PrismaService);
	});

	const entry = {
		action: 'vehicle.update',
		targetType: 'Vehicle',
		targetId: 'v1',
	};

	it('inclui o requestId do contexto nos metadata', async () => {
		await requestIdStorage.run('req-123', () => service.record(entry));
		expect(create).toHaveBeenCalledWith({
			data: expect.objectContaining({
				metadata: { requestId: 'req-123' },
			}),
		});
	});

	it('não sobrescreve um requestId explícito nos metadata', async () => {
		await requestIdStorage.run('req-123', () =>
			service.record({ ...entry, metadata: { requestId: 'manual' } }),
		);
		expect(create.mock.calls[0][0].data.metadata).toEqual({
			requestId: 'manual',
		});
	});

	it('sem contexto e sem metadata grava metadata undefined', async () => {
		await service.record(entry);
		expect(create.mock.calls[0][0].data.metadata).toBeUndefined();
	});

	it('sem contexto mantém os metadata fornecidos', async () => {
		await service.record({ ...entry, metadata: { plate: 'LD-1' } });
		expect(create.mock.calls[0][0].data.metadata).toEqual({
			plate: 'LD-1',
		});
	});
});
