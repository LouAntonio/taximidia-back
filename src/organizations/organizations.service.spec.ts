import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
} from '@nestjs/common';
import { jest } from '@jest/globals';
import { OrganizationsService } from './organizations.service.js';

describe('OrganizationsService', () => {
	const prisma = {
		organization: {
			findFirst: jest.fn(),
			findUnique: jest.fn(),
			update: jest.fn(),
			findMany: jest.fn(),
			count: jest.fn(),
		},
		member: {
			findFirst: jest.fn(),
			findMany: jest.fn(),
			count: jest.fn(),
			updateMany: jest.fn(),
			update: jest.fn(),
		},
		invitation: { findMany: jest.fn(), findFirst: jest.fn() },
		account: { findFirst: jest.fn() },
		user: { findUnique: jest.fn() },
		auditLog: { findMany: jest.fn() },
		$transaction: jest.fn(async (arg: any) =>
			typeof arg === 'function' ? arg(prisma) : Promise.all(arg),
		),
	} as any;
	const auth = {
		api: {
			createInvitation: jest.fn(),
			updateMemberRole: jest.fn(),
			removeMember: jest.fn(),
			cancelInvitation: jest.fn(),
		},
	} as any;
	const audit = {
		record: (jest.fn() as any).mockResolvedValue(undefined),
	} as any;
	const r2 = {
		isConfigured: true,
		publicUrl: (jest.fn() as any).mockImplementation(
			(k: string) => `https://cdn.test/${k}`,
		),
	} as any;
	const notifications = {
		createForUser: (jest.fn() as any).mockResolvedValue(undefined),
		createForOrganizationMembers: (jest.fn() as any).mockResolvedValue({
			created: 0,
		}),
	} as any;

	let service: OrganizationsService;

	beforeEach(() => {
		jest.clearAllMocks();
		service = new OrganizationsService(
			prisma,
			auth,
			audit,
			r2,
			notifications,
		);
	});

	it('rejects role incompatible with organization type', async () => {
		prisma.organization.findFirst.mockResolvedValue({
			id: 'org1',
			type: 'FLEET_PARTNER',
			deletedAt: null,
			suspendedAt: null,
			_count: { members: 1, invitations: 0 },
		});
		prisma.member.findFirst.mockResolvedValue({
			id: 'm1',
			role: 'owner',
			organizationId: 'org1',
			userId: 'u1',
		});
		await expect(
			service.inviteMember(
				'org1',
				'u1',
				{ email: 'a@b.test', role: 'campaign_manager' as any },
				new Headers(),
			),
		).rejects.toBeInstanceOf(BadRequestException);
	});

	it('blocks ownership transfer when actor is not owner', async () => {
		prisma.organization.findFirst.mockResolvedValue({
			id: 'org1',
			type: 'ADVERTISER',
			deletedAt: null,
			suspendedAt: null,
			_count: { members: 2, invitations: 0 },
		});
		prisma.member.findFirst.mockResolvedValue({
			id: 'm1',
			role: 'admin',
			organizationId: 'org1',
			userId: 'u1',
		});
		prisma.user.findUnique.mockResolvedValue({ role: 'USER' });
		await expect(
			service.transferOwnership(
				'org1',
				'u1',
				{ newOwnerMemberId: 'm2' } as any,
				new Date().toISOString(),
			),
		).rejects.toBeInstanceOf(ForbiddenException);
	});

	it('computes advertiser onboarding as incomplete without billing profile fields', async () => {
		prisma.organization.findFirst.mockResolvedValue({
			id: 'org1',
			type: 'ADVERTISER',
			deletedAt: null,
			suspendedAt: null,
			billingEmail: null,
			phone: null,
			taxId: null,
			address: null,
			city: null,
			profile: {},
			onboardingCompletedAt: null,
			_count: { members: 1, invitations: 0 },
		});
		prisma.member.findFirst.mockResolvedValue({
			id: 'm1',
			role: 'owner',
			organizationId: 'org1',
			userId: 'u1',
		});
		prisma.member.findMany.mockResolvedValue([]);
		prisma.invitation.findMany.mockResolvedValue([]);
		const result = await service.getOrganizationForMember(
			'org1',
			'u1',
			'USER',
		);
		expect(result.onboarding.completed).toBe(false);
		expect(result.onboarding.steps.advertiserProfile).toBe(false);
	});

	it('soft-deletes organization by freeing slug', async () => {
		prisma.organization.findFirst.mockResolvedValue({
			id: 'org1',
			slug: 'acme',
			type: 'ADVERTISER',
			deletedAt: null,
			suspendedAt: null,
			suspensionReason: null,
			_count: { members: 1, invitations: 0 },
		});
		prisma.organization.update.mockResolvedValue({
			id: 'org1',
			slug: 'acme:deleted:org1',
			type: 'ADVERTISER',
			deletedAt: new Date(),
			suspendedAt: new Date(),
			suspensionReason: 'soft-deleted',
			_count: { members: 1, invitations: 0 },
		});
		const result = await service.softDeleteOrganizationAdmin(
			'admin1',
			'org1',
		);
		expect(prisma.organization.update).toHaveBeenCalled();
		expect((result as any).slug).toContain(':deleted:org1');
	});

	it('masks payoutAccountNumber for any member, including viewer', async () => {
		prisma.organization.findFirst.mockResolvedValue({
			id: 'org1',
			type: 'FLEET_PARTNER',
			deletedAt: null,
			suspendedAt: null,
			billingEmail: 'billing@test.com',
			phone: '923000000',
			taxId: '12345',
			address: 'Luanda',
			city: 'Luanda',
			profile: {
				fleetPayout: {
					payoutAccountNumber: 'AO060001234567890',
					payoutBankName: 'Banco Teste',
				},
			},
			onboardingCompletedAt: null,
			_count: { members: 1, invitations: 0 },
		});
		prisma.member.findFirst.mockResolvedValue({
			id: 'm1',
			role: 'viewer',
			organizationId: 'org1',
			userId: 'u1',
		});
		prisma.member.findMany.mockResolvedValue([]);
		prisma.invitation.findMany.mockResolvedValue([]);
		const result = await service.getOrganizationForMember(
			'org1',
			'u1',
			'USER',
		);
		const serialized = JSON.stringify(result);
		expect(serialized).not.toContain('AO060001234567890');
		const payout = (result.profile as any).fleetPayout;
		expect(payout.payoutAccountNumber).toBeUndefined();
		expect(payout.payoutAccountNumberMasked).toContain('7890');
		expect(payout.payoutBankName).toBe('Banco Teste');
	});

	it('resendInvitation repõe o convite original se a criação falhar após cancelar', async () => {
		prisma.organization.findFirst.mockResolvedValue({
			id: 'org1',
			type: 'ADVERTISER',
			deletedAt: null,
			suspendedAt: null,
			_count: { members: 1, invitations: 0 },
		});
		prisma.member.findFirst.mockResolvedValue({
			id: 'm1',
			role: 'owner',
			organizationId: 'org1',
			userId: 'u1',
		});
		prisma.invitation.findFirst.mockResolvedValue({
			id: 'inv-1',
			organizationId: 'org1',
			email: 'convite@test.com',
			role: 'campaign_manager',
			status: 'pending',
		});
		auth.api.cancelInvitation.mockResolvedValue({ status: true });
		auth.api.createInvitation
			.mockRejectedValueOnce(new Error('falha na criação'))
			.mockResolvedValueOnce({ id: 'inv-restaurado' });

		await expect(
			service.resendInvitation('org1', 'u1', 'inv-1', new Headers()),
		).rejects.toThrow('falha na criação');

		expect(auth.api.createInvitation).toHaveBeenCalledTimes(2);
		expect(audit.record).toHaveBeenCalledWith(
			expect.objectContaining({
				action: 'org.invitationResendFailed',
				actorUserId: 'u1',
				metadata: expect.objectContaining({
					previousInvitationId: 'inv-1',
					restored: true,
				}),
			}),
		);
	});

	it('rejects restore when original slug is taken', async () => {
		prisma.organization.findFirst.mockResolvedValue({
			id: 'org1',
			slug: 'acme:deleted:org1',
			type: 'ADVERTISER',
			deletedAt: new Date(),
			suspendedAt: new Date(),
			suspensionReason: 'soft-deleted',
			_count: { members: 1, invitations: 0 },
		});
		prisma.organization.findUnique.mockResolvedValue({ id: 'other' });
		await expect(
			service.restoreOrganizationAdmin('admin1', 'org1'),
		).rejects.toBeInstanceOf(ConflictException);
	});
});
