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

	describe('list (scope por papel)', () => {
		let findMany: jest.Mock;
		let count: jest.Mock;
		let memberFindFirst: jest.Mock;
		let listService: AuditService;

		const query = { page: 1, pageSize: 20 };

		beforeEach(() => {
			findMany = jest.fn().mockResolvedValue([]);
			count = jest.fn().mockResolvedValue(0);
			memberFindFirst = jest.fn().mockResolvedValue({ role: 'owner' });
			listService = new AuditService({
				auditLog: { create, findMany, count },
				member: { findFirst: memberFindFirst },
			} as unknown as PrismaService);
		});

		it('ADMIN sem filtro de org lista tudo', async () => {
			await listService.list({ userId: 'a1', role: 'ADMIN' }, query);
			expect(findMany.mock.calls[0][0].where).toEqual({ AND: [{}] });
		});

		it('USER por omissão só vê as próprias acções', async () => {
			await listService.list({ userId: 'u1', role: 'USER' }, query);
			expect(findMany.mock.calls[0][0].where).toEqual({
				AND: [{ actorUserId: 'u1' }],
			});
		});

				it('owner da org ve a actividade completa da organizacao (so org)', async () => {
			await listService.list(
				{ userId: 'u1', role: 'USER' },
				{
					...query,
					scope: 'organization',
					organizationId: '019a0000-0000-7000-8000-0000000000aa',
				},
			);
			const where = JSON.stringify(findMany.mock.calls[0][0].where);
			expect(where).toContain('019a0000-0000-7000-8000-0000000000aa');
			expect(where).toContain('Organization');
			expect(where).not.toContain('"actorUserId":"u1"');
		});

		it('qualquer membro (viewer) ve a actividade completa da org com scope=organization', async () => {
			memberFindFirst.mockResolvedValue({ id: 'm1', role: 'viewer' });
			await listService.list(
				{ userId: 'u1', role: 'USER' },
				{
					...query,
					scope: 'organization',
					organizationId: '019a0000-0000-7000-8000-0000000000aa',
				},
			);
			const where = JSON.stringify(findMany.mock.calls[0][0].where);
			expect(where).toContain('019a0000-0000-7000-8000-0000000000aa');
			expect(where).toContain('Organization');
			expect(where).not.toContain('"actorUserId":"u1"');
		});

		it('não-membro com scope=organization só vê as próprias acções', async () => {
			memberFindFirst.mockResolvedValue(null);
			await listService.list(
				{ userId: 'u1', role: 'USER' },
				{
					...query,
					scope: 'organization',
					organizationId: '019a0000-0000-7000-8000-0000000000aa',
				},
			);
			expect(findMany.mock.calls[0][0].where).toEqual({
				AND: [{ actorUserId: 'u1' }],
			});
		});

		it('scope=mine força só as próprias mesmo sendo membro', async () => {
			memberFindFirst.mockResolvedValue({ id: 'm1', role: 'owner' });
			await listService.list(
				{ userId: 'u1', role: 'USER' },
				{
					...query,
					scope: 'mine',
					organizationId: '019a0000-0000-7000-8000-0000000000aa',
				},
			);
			expect(findMany.mock.calls[0][0].where).toEqual({
				AND: [{ actorUserId: 'u1' }],
			});
			expect(memberFindFirst).not.toHaveBeenCalled();
		});

		it('MODERATOR vê o domínio de moderação', async () => {
			await listService.list({ userId: 'm1', role: 'MODERATOR' }, query);
			const where = JSON.stringify(findMany.mock.calls[0][0].where);
			expect(where).toContain('Creative');
			expect(where).toContain('creative.');
		});

		it('remove chaves sensíveis dos metadata apresentados', async () => {
			findMany.mockResolvedValue([
				{
					id: 'x1',
					metadata: { previousEmail: 'a@b.ao', keep: 1 },
				},
			]);
			const result = await listService.list(
				{ userId: 'a1', role: 'ADMIN' },
				query,
			);
			expect(result.items[0].metadata).toEqual({ keep: 1 });
		});
	});
});
