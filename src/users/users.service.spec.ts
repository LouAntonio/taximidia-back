import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { AuthService } from '@thallesp/nestjs-better-auth';
import { hashPassword } from 'better-auth/crypto';
import { AuditService } from '../audit/audit.service.js';
import type { Env } from '../config/env.validation.js';
import type { Auth } from '../auth/auth.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { R2StorageService } from '../media/r2.storage.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { UsersService } from './users.service.js';

const USER_ID = '019a0000-0000-7000-8000-0000000000cc';
const ACTOR_ID = '019a0000-0000-7000-8000-0000000000dd';
const PASSWORD = 'correct-password';

type MockPrisma = Record<string, Record<string, jest.Mock>> & {
	$transaction: jest.Mock;
};

describe('UsersService', () => {
	let service: UsersService;
	let prisma: MockPrisma;
	let authApi: Record<string, jest.Mock>;
	let audit: { record: jest.Mock };
	let notifications: { enqueueEmail: jest.Mock; createForUser: jest.Mock };
	let passwordHash: string;

	const userRow = (overrides: Record<string, unknown> = {}) => ({
		id: USER_ID,
		email: 'old@x.ao',
		name: 'Utilizador',
		role: 'USER',
		deletedAt: null,
		banned: false,
		banReason: null,
		avatarKey: null,
		image: null,
		...overrides,
	});

	beforeAll(async () => {
		passwordHash = await hashPassword(PASSWORD);
	});

	beforeEach(() => {
		const tx = {
			account: { update: jest.fn().mockResolvedValue({}) },
			session: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
			user: { update: jest.fn().mockResolvedValue(userRow()) },
		};
		prisma = {
			user: {
				findFirst: jest.fn().mockResolvedValue(userRow()),
				findUnique: jest.fn().mockResolvedValue(null),
				count: jest.fn().mockResolvedValue(1),
				update: jest.fn().mockResolvedValue(userRow()),
			},
			account: {
				findFirst: jest.fn().mockResolvedValue({
					id: 'acc-1',
					password: passwordHash,
					providerId: 'credential',
				}),
			},
			session: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
			auditLog: {
				findFirst: jest.fn().mockResolvedValue({
					metadata: { previousEmail: 'old@x.ao' },
				}),
			},
			$transaction: jest.fn(async (fn: (value: unknown) => unknown) =>
				fn(tx),
			),
		} as unknown as MockPrisma;
		authApi = {
			changeEmail: jest.fn().mockResolvedValue({ status: true }),
			setRole: jest.fn().mockResolvedValue({ status: true }),
		};
		audit = { record: jest.fn().mockResolvedValue(undefined) };
		notifications = {
			enqueueEmail: jest.fn().mockResolvedValue(undefined),
			createForUser: jest.fn().mockResolvedValue({ id: 'n1' }),
		};
		service = new UsersService(
			prisma as unknown as PrismaService,
			{ api: authApi } as unknown as AuthService<Auth>,
			audit as unknown as AuditService,
			notifications as unknown as NotificationsService,
			{
				publicUrl: jest.fn(() => null),
			} as unknown as R2StorageService,
			{ get: jest.fn(() => undefined) } as unknown as ConfigService<
				Env,
				true
			>,
		);
	});

	it('stepUp valida a senha actual e regista auditoria', async () => {
		await expect(service.stepUp(USER_ID, PASSWORD)).resolves.toEqual({
			ok: true,
			freshForSeconds: 900,
		});
		expect(audit.record).toHaveBeenCalledWith(
			expect.objectContaining({ action: 'user.stepUpVerified' }),
		);
		await expect(service.stepUp(USER_ID, 'errada')).rejects.toBeInstanceOf(
			ForbiddenException,
		);
	});

	it('stepUp falha em conta sem senha local', async () => {
		prisma.account.findFirst.mockResolvedValue({ password: null });
		await expect(service.stepUp(USER_ID, PASSWORD)).rejects.toBeInstanceOf(
			BadRequestException,
		);
	});

	it('changeEmail exige step-up com sessão stale e sem senha', async () => {
		const stale = new Date(Date.now() - 60 * 60 * 1000);
		await expect(
			service.changeEmail(
				USER_ID,
				'new@x.ao',
				undefined,
				new Headers(),
				stale,
			),
		).rejects.toBeInstanceOf(ForbiddenException);
		expect(authApi.changeEmail).not.toHaveBeenCalled();
	});

	it('changeEmail com senha correcta delega no Better Auth e audita', async () => {
		const stale = new Date(Date.now() - 60 * 60 * 1000);
		await service.changeEmail(
			USER_ID,
			'new@x.ao',
			undefined,
			new Headers(),
			stale,
			PASSWORD,
		);
		expect(authApi.changeEmail).toHaveBeenCalledWith(
			expect.objectContaining({
				body: { newEmail: 'new@x.ao', callbackURL: undefined },
			}),
		);
		expect(audit.record).toHaveBeenCalledWith(
			expect.objectContaining({ action: 'user.emailChangeRequested' }),
		);
	});

	it('changePassword rejeita senha actual errada sem tocar na conta', async () => {
		await expect(
			service.changePassword(
				USER_ID,
				{
					currentPassword: 'errada',
					newPassword: 'new-password-123',
					revokeOtherSessions: false,
				},
				'sess-1',
			),
		).rejects.toBeInstanceOf(BadRequestException);
		expect(prisma.$transaction).not.toHaveBeenCalled();
	});

	it('changePassword grava novo hash e revoga outras sessões', async () => {
		const tx = {
			account: { update: jest.fn().mockResolvedValue({}) },
			session: { deleteMany: jest.fn().mockResolvedValue({ count: 2 }) },
		};
		prisma.$transaction.mockImplementation(
			async (fn: (value: unknown) => unknown) => fn(tx),
		);

		await service.changePassword(
			USER_ID,
			{
				currentPassword: PASSWORD,
				newPassword: 'new-password-123',
				revokeOtherSessions: true,
			},
			'sess-1',
		);

		const updateArg = tx.account.update.mock.calls[0][0];
		expect(updateArg.data.password).not.toBe(passwordHash);
		expect(tx.session.deleteMany).toHaveBeenCalledWith({
			where: { userId: USER_ID, id: { not: 'sess-1' } },
		});
		expect(notifications.enqueueEmail).toHaveBeenCalled();
		expect(notifications.createForUser).toHaveBeenCalled();
	});

	it('protege o último ADMIN na troca de papel e no soft-delete', async () => {
		prisma.user.findFirst.mockResolvedValue(userRow({ role: 'ADMIN' }));
		prisma.user.count.mockResolvedValue(1);

		await expect(
			service.setUserRoleAdmin(ACTOR_ID, USER_ID, 'USER', new Headers()),
		).rejects.toBeInstanceOf(ConflictException);
		await expect(
			service.softDeleteUserAdmin(ACTOR_ID, USER_ID),
		).rejects.toBeInstanceOf(ConflictException);
		await expect(
			service.setUserRoleAdmin(USER_ID, USER_ID, 'USER', new Headers()),
		).rejects.toBeInstanceOf(BadRequestException);
		await expect(
			service.softDeleteUserAdmin(USER_ID, USER_ID),
		).rejects.toBeInstanceOf(BadRequestException);
		expect(authApi.setRole).not.toHaveBeenCalled();
	});

	it('softDeleteUserAdmin liberta o email e revoga sessões', async () => {
		const tx = {
			session: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
			user: { update: jest.fn().mockResolvedValue(userRow()) },
		};
		prisma.$transaction.mockImplementation(
			async (fn: (value: unknown) => unknown) => fn(tx),
		);

		await service.softDeleteUserAdmin(ACTOR_ID, USER_ID);

		expect(tx.session.deleteMany).toHaveBeenCalledWith({
			where: { userId: USER_ID },
		});
		expect(tx.user.update).toHaveBeenCalledWith({
			where: { id: USER_ID },
			data: expect.objectContaining({
				deletedAt: expect.any(Date),
				banned: true,
				email: `old@x.ao:deleted:${USER_ID}`,
			}),
		});
		expect(audit.record).toHaveBeenCalledWith(
			expect.objectContaining({ action: 'user.softDeleted' }),
		);
	});

	it('restoreUserAdmin repõe o email original registado na auditoria', async () => {
		prisma.user.findFirst.mockResolvedValue(
			userRow({
				deletedAt: new Date(),
				banned: true,
				email: `old@x.ao:deleted:${USER_ID}`,
			}),
		);
		prisma.user.update.mockResolvedValue(userRow());

		const restored = await service.restoreUserAdmin(ACTOR_ID, USER_ID);

		expect(prisma.user.update).toHaveBeenCalledWith({
			where: { id: USER_ID },
			data: {
				email: 'old@x.ao',
				deletedAt: null,
				banned: false,
				banReason: null,
			},
		});
		expect(restored.email).toBe('old@x.ao');
		expect(audit.record).toHaveBeenCalledWith(
			expect.objectContaining({ action: 'user.restored' }),
		);
	});

	it('restore bloqueia email original ocupado e utilizador não apagado', async () => {
		prisma.user.findFirst.mockResolvedValue(
			userRow({
				deletedAt: new Date(),
				email: `old@x.ao:deleted:${USER_ID}`,
			}),
		);
		prisma.user.findUnique.mockResolvedValue({ id: ACTOR_ID });
		await expect(
			service.restoreUserAdmin(ACTOR_ID, USER_ID),
		).rejects.toBeInstanceOf(ConflictException);

		prisma.user.findFirst.mockResolvedValue(userRow());
		await expect(
			service.restoreUserAdmin(ACTOR_ID, USER_ID),
		).rejects.toBeInstanceOf(BadRequestException);
	});

	it('filtra organizações soft-deleted em getMe, listMyOrganizations e getMyPermissions', async () => {
		const membership = {
			organizationId: 'org-1',
			role: 'owner',
			createdAt: new Date(),
			organization: {
				id: 'org-1',
				name: 'Acme',
				slug: 'acme',
				type: 'ADVERTISER',
				logo: null,
			},
		};
		(prisma as any).member = {
			findMany: jest.fn().mockResolvedValue([membership]),
		};
		(prisma as any).account = {
			...prisma.account,
			findMany: jest.fn().mockResolvedValue([]),
		};
		(prisma as any).session = {
			...prisma.session,
			count: jest.fn().mockResolvedValue(0),
		};
		(prisma as any).invitation = {
			count: jest.fn().mockResolvedValue(0),
		};

		const expectedWhere = {
			userId: USER_ID,
			organization: { deletedAt: null },
		};

		await service.getMe(USER_ID, 'org-apagada');
		expect(prisma.member.findMany).toHaveBeenCalledWith(
			expect.objectContaining({ where: expectedWhere }),
		);

		const me = await service.getMe(USER_ID, 'org-apagada');
		expect(me.activeOrganization).toBeNull();
		expect(me.activeOrganizationId).toBeNull();

		await service.listMyOrganizations(USER_ID);
		expect(prisma.member.findMany).toHaveBeenLastCalledWith(
			expect.objectContaining({ where: expectedWhere }),
		);

		const permissions = await service.getMyPermissions(
			USER_ID,
			'org-apagada',
		);
		expect(permissions.organization.activeOrganizationId).toBeNull();
		expect(permissions.organization.activeRole).toBeNull();
	});
});
