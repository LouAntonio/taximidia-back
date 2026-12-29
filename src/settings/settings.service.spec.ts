import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { AuditService } from '../audit/audit.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from './settings.service.js';

describe('SettingsService', () => {
	let service: SettingsService;
	let findMany: jest.Mock;
	let upsert: jest.Mock;
	let transaction: jest.Mock;
	let auditRecord: jest.Mock;

	const envValues: Record<string, number> = {
		MEDIA_PENDING_TTL_HOURS: 24,
		MEDIA_PROCESSING_STALE_MINUTES: 30,
		MEDIA_FAILED_RAW_TTL_DAYS: 7,
		MEDIA_RAW_RETENTION_DAYS: 15,
		MEDIA_DELETED_RETENTION_DAYS: 30,
		MEDIA_ORPHAN_GRACE_HOURS: 24,
		NOTIFICATION_READ_RETENTION_DAYS: 90,
		NOTIFICATION_UNREAD_RETENTION_DAYS: 180,
	};

	beforeEach(() => {
		findMany = jest.fn().mockResolvedValue([]);
		upsert = jest.fn().mockResolvedValue({});
		transaction = jest
			.fn()
			.mockImplementation(async (ops: Promise<unknown>[]) =>
				Promise.all(ops),
			);
		auditRecord = jest.fn().mockResolvedValue(undefined);
		const config = {
			get: jest.fn((key: string) => envValues[key]),
		} as unknown as ConfigService<Record<string, unknown>, true>;
		const prisma = {
			platformSetting: { findMany, upsert },
			$transaction: transaction,
		} as unknown as PrismaService;
		const audit = {
			record: auditRecord,
		} as unknown as AuditService;
		service = new SettingsService(prisma, config, audit);
	});

	it('lista valores do env quando não há override em BD', async () => {
		const items = await service.list();
		const pending = items.find(
			(item) => item.key === 'media.pendingTtlHours',
		);
		expect(pending).toMatchObject({ value: 24, source: 'env' });
	});

	it('valores em BD fazem override do env', async () => {
		findMany.mockResolvedValue([
			{ key: 'media.pendingTtlHours', value: 48 },
		]);
		const items = await service.list();
		const pending = items.find(
			(item) => item.key === 'media.pendingTtlHours',
		);
		expect(pending).toMatchObject({ value: 48, source: 'database' });
	});

	it('rejeita chaves desconhecidas e valores fora do intervalo', async () => {
		await expect(
			service.update('a1', new Date(), undefined, [
				{ key: 'desconhecida', value: 1 },
			]),
		).rejects.toBeInstanceOf(BadRequestException);
		await expect(
			service.update('a1', new Date(), undefined, [
				{ key: 'media.pendingTtlHours', value: 0 },
			]),
		).rejects.toBeInstanceOf(BadRequestException);
	});

	it('actualiza, audita com antes/depois e devolve a lista', async () => {
		const result = await service.update('a1', new Date(), undefined, [
			{ key: 'media.pendingTtlHours', value: 48 },
		]);
		expect(upsert).toHaveBeenCalledWith(
			expect.objectContaining({
				where: { key: 'media.pendingTtlHours' },
				create: expect.objectContaining({ value: 48 }),
			}),
		);
		expect(auditRecord).toHaveBeenCalledWith(
			expect.objectContaining({
				action: 'settings.updated',
				metadata: {
					changes: [
						{
							key: 'media.pendingTtlHours',
							previousValue: 24,
							value: 48,
						},
					],
				},
			}),
		);
		expect(result).toHaveLength(9);
	});
});
