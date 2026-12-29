import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';

export type MaintenanceCleanupSummary = {
	sessionsDeleted: number;
	verificationsDeleted: number;
	invitationsDeleted: number;
	notificationsReadDeleted: number;
	notificationsUnreadDeleted: number;
};

@Injectable()
export class MaintenanceService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly config: ConfigService<Env, true>,
		private readonly settings: SettingsService,
	) {}

	async runCleanup(now = new Date()): Promise<MaintenanceCleanupSummary> {
		const readRetentionDays = await this.settings.getInt(
			'maintenance.notificationReadRetentionDays',
			this.config.get('NOTIFICATION_READ_RETENTION_DAYS', {
				infer: true,
			}),
		);
		const unreadRetentionDays = await this.settings.getInt(
			'maintenance.notificationUnreadRetentionDays',
			this.config.get('NOTIFICATION_UNREAD_RETENTION_DAYS', {
				infer: true,
			}),
		);

		const readCutoff = new Date(now);
		readCutoff.setDate(readCutoff.getDate() - readRetentionDays);
		const unreadCutoff = new Date(now);
		unreadCutoff.setDate(unreadCutoff.getDate() - unreadRetentionDays);

		const [
			sessions,
			verifications,
			invitations,
			notificationsRead,
			notificationsUnread,
		] = await Promise.all([
			this.prisma.session.deleteMany({
				where: { expiresAt: { lt: now } },
			}),
			this.prisma.verification.deleteMany({
				where: { expiresAt: { lt: now } },
			}),
			this.prisma.invitation.deleteMany({
				where: { expiresAt: { lt: now }, status: 'pending' },
			}),
			this.prisma.notification.deleteMany({
				where: { readAt: { not: null }, createdAt: { lt: readCutoff } },
			}),
			this.prisma.notification.deleteMany({
				where: { readAt: null, createdAt: { lt: unreadCutoff } },
			}),
		]);

		return {
			sessionsDeleted: sessions.count,
			verificationsDeleted: verifications.count,
			invitationsDeleted: invitations.count,
			notificationsReadDeleted: notificationsRead.count,
			notificationsUnreadDeleted: notificationsUnread.count,
		};
	}
}
