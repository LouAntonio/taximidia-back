import { ConfigService } from '@nestjs/config';
import { MaintenanceService } from './maintenance.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { SettingsService } from '../settings/settings.service.js';

describe('MaintenanceService', () => {
	it('remove sessões/verificações/convites expirados e notificações antigas', async () => {
		const sessionDeleteMany = jest.fn().mockResolvedValue({ count: 2 });
		const verificationDeleteMany = jest
			.fn()
			.mockResolvedValue({ count: 3 });
		const invitationDeleteMany = jest.fn().mockResolvedValue({ count: 1 });
		const notificationDeleteMany = jest
			.fn()
			.mockResolvedValueOnce({ count: 4 })
			.mockResolvedValueOnce({ count: 5 });
		const gpsPositionDeleteMany = jest.fn().mockResolvedValue({ count: 6 });

		const prisma = {
			session: { deleteMany: sessionDeleteMany },
			verification: { deleteMany: verificationDeleteMany },
			invitation: { deleteMany: invitationDeleteMany },
			notification: { deleteMany: notificationDeleteMany },
			gpsPosition: { deleteMany: gpsPositionDeleteMany },
		} as unknown as PrismaService;

		const config = {
			get: jest.fn((key: string) => {
				const values: Record<string, number> = {
					NOTIFICATION_READ_RETENTION_DAYS: 90,
					NOTIFICATION_UNREAD_RETENTION_DAYS: 180,
					GPS_POSITION_RETENTION_DAYS: 90,
				};
				return values[key];
			}),
		} as unknown as ConfigService<any, true>;

		const settings = {
			getInt: jest.fn(async (_key: string, fallback: number) => fallback),
		} as unknown as SettingsService;
		const service = new MaintenanceService(prisma, config, settings);
		const now = new Date('2026-04-29T00:00:00Z');
		const summary = await service.runCleanup(now);

		expect(summary).toEqual({
			sessionsDeleted: 2,
			verificationsDeleted: 3,
			invitationsDeleted: 1,
			notificationsReadDeleted: 4,
			notificationsUnreadDeleted: 5,
			gpsPositionsDeleted: 6,
		});

		expect(sessionDeleteMany).toHaveBeenCalledWith({
			where: { expiresAt: { lt: now } },
		});
		expect(verificationDeleteMany).toHaveBeenCalledWith({
			where: { expiresAt: { lt: now } },
		});
		expect(invitationDeleteMany).toHaveBeenCalledWith({
			where: { expiresAt: { lt: now }, status: 'pending' },
		});

		const readCutoff = new Date('2026-01-29T00:00:00.000Z');
		const unreadCutoff = new Date('2025-10-31T00:00:00.000Z');
		expect(notificationDeleteMany).toHaveBeenNthCalledWith(1, {
			where: { readAt: { not: null }, createdAt: { lt: readCutoff } },
		});
		expect(notificationDeleteMany).toHaveBeenNthCalledWith(2, {
			where: { readAt: null, createdAt: { lt: unreadCutoff } },
		});
	});
});
