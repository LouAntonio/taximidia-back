import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
	HttpException,
	Injectable,
	NotFoundException,
} from '@nestjs/common';
import { AuthService } from '@thallesp/nestjs-better-auth';
import { verifyPassword } from 'better-auth/crypto';
import { AuditService } from '../audit/audit.service.js';
import type { Auth } from '../auth/auth.js';
import { isMemberRoleAllowedForOrganizationType } from '../auth/access-control/index.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
	AdminUpdateOrganizationInput,
	InviteMemberInput,
	ListOrganizationsAdminQuery,
	TransferOwnershipInput,
	UpdateMemberRoleInput,
	UpdateOrganizationInput,
	UpsertOrganizationProfileInput,
} from './organizations.schemas.js';

const SESSION_FRESH_AGE_MS = 15 * 60 * 1000;

type OrgWithCounts = Prisma.OrganizationGetPayload<{
	include: { _count: { select: { members: true; invitations: true } } };
}>;

@Injectable()
export class OrganizationsService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly auth: AuthService<Auth>,
		private readonly audit: AuditService,
	) {}

	private async callAuth<T>(fn: () => Promise<T>): Promise<T> {
		try {
			return await fn();
		} catch (error) {
			const candidate = error as {
				statusCode?: number;
				status?: number;
				body?: { message?: string; statusCode?: number };
				message?: string;
			};
			const status =
				candidate?.statusCode ??
				candidate?.status ??
				candidate?.body?.statusCode;
			if (typeof status === 'number' && status >= 400 && status < 600) {
				throw new HttpException(
					candidate?.body?.message ??
						candidate?.message ??
						'Erro de organiza??o',
					status,
				);
			}
			throw error;
		}
	}

	private async record(
		action: string,
		actorUserId: string | null,
		targetId: string,
		metadata?: Record<string, unknown>,
	) {
		await this.audit
			.record({
				actorUserId,
				action,
				targetType: 'Organization',
				targetId,
				metadata,
			})
			.catch(() => undefined);
	}

	private isSessionFresh(sessionCreatedAt: Date | string) {
		return (
			Date.now() - new Date(sessionCreatedAt).getTime() <
			SESSION_FRESH_AGE_MS
		);
	}

	private async requireStepUp(
		userId: string,
		sessionCreatedAt: Date | string,
		currentPassword?: string,
	) {
		if (this.isSessionFresh(sessionCreatedAt)) return;
		const account = await this.prisma.account.findFirst({
			where: { userId, providerId: 'credential' },
			select: { password: true },
		});
		if (currentPassword) {
			if (!account?.password)
				throw new BadRequestException(
					'Esta conta n?o tem senha local; reautentica-te para continuar',
				);
			const valid = await verifyPassword({
				hash: account.password,
				password: currentPassword,
			});
			if (!valid) throw new ForbiddenException('Senha actual incorrecta');
			return;
		}
		if (account?.password) {
			throw new ForbiddenException({
				message:
					'Step-up necess?rio: confirma a senha actual ou reautentica-te recentemente',
				code: 'STEP_UP_REQUIRED',
			});
		}
		throw new ForbiddenException({
			message:
				'Step-up necess?rio: reautentica-te recentemente para continuar',
			code: 'STEP_UP_REQUIRED',
		});
	}

	private async requireOrg(
		id: string,
		options: { includeDeleted?: boolean } = {},
	) {
		const org = await this.prisma.organization.findFirst({
			where: {
				id,
				...(options.includeDeleted ? {} : { deletedAt: null }),
			},
			include: {
				_count: { select: { members: true, invitations: true } },
			},
		});
		if (!org) throw new NotFoundException('Organiza??o n?o encontrada');
		return org;
	}

	private async requireActiveOrg(id: string) {
		const org = await this.requireOrg(id);
		if (org.suspendedAt)
			throw new ForbiddenException('Organiza??o suspensa');
		return org;
	}

	private async getMembership(organizationId: string, userId: string) {
		return this.prisma.member.findFirst({
			where: { organizationId, userId },
			include: {
				user: {
					select: { id: true, name: true, email: true, role: true },
				},
			},
		});
	}

	private async requireMembership(organizationId: string, userId: string) {
		const member = await this.getMembership(organizationId, userId);
		if (!member)
			throw new ForbiddenException('N?o pertences a esta organiza??o');
		return member;
	}

	private async requireOrgManager(organizationId: string, userId: string) {
		const member = await this.requireMembership(organizationId, userId);
		if (!['owner', 'admin'].includes(member.role))
			throw new ForbiddenException('Apenas owner/admin da organiza??o');
		return member;
	}

	private isGlobalAdmin(role: string | null | undefined) {
		return role === 'ADMIN';
	}

	private assertRoleAllowedForType(type: string, role: string) {
		if (!isMemberRoleAllowedForOrganizationType(type, role)) {
			throw new BadRequestException(
				`Role ${role} n?o ? permitido para organiza??o ${type}`,
			);
		}
	}

	private presentOrg(org: OrgWithCounts) {
		return {
			...org,
			status: org.deletedAt
				? 'deleted'
				: org.suspendedAt
					? 'suspended'
					: 'active',
			onboarding: this.computeOnboarding(org),
		};
	}

	private computeOnboarding(org: {
		type: string;
		billingEmail: string | null;
		phone: string | null;
		taxId: string | null;
		address: string | null;
		city: string | null;
		profile: unknown;
		onboardingCompletedAt: Date | null;
		_count?: { members: number };
	}) {
		const common = Boolean(
			org.billingEmail &&
			org.phone &&
			org.taxId &&
			org.address &&
			org.city,
		);
		const profile = (org.profile ?? {}) as Record<string, unknown>;
		const advertiser =
			org.type === 'ADVERTISER'
				? Boolean((profile.advertiserProfile as any)?.companyName)
				: true;
		const fleet =
			org.type === 'FLEET_PARTNER'
				? Boolean((profile.fleetProfile as any)?.operatorName)
				: true;
		const hasMembers = (org._count?.members ?? 1) > 0;
		const completed = common && advertiser && fleet && hasMembers;
		return {
			completed: Boolean(org.onboardingCompletedAt) || completed,
			steps: {
				commonProfile: common,
				advertiserProfile:
					org.type === 'ADVERTISER' ? advertiser : null,
				fleetProfile: org.type === 'FLEET_PARTNER' ? fleet : null,
				hasMembers,
			},
		};
	}

	async getOrganizationForMember(
		orgId: string,
		userId: string,
		userRole?: string | null,
	) {
		const org = await this.requireOrg(orgId);
		if (!this.isGlobalAdmin(userRole))
			await this.requireMembership(orgId, userId);
		const [members, pendingInvitations] = await Promise.all([
			this.prisma.member.findMany({
				where: { organizationId: orgId },
				include: {
					user: {
						select: {
							id: true,
							name: true,
							email: true,
							image: true,
							role: true,
						},
					},
				},
				orderBy: { createdAt: 'asc' },
			}),
			this.prisma.invitation.findMany({
				where: { organizationId: orgId, status: 'pending' },
				orderBy: { expiresAt: 'asc' },
			}),
		]);
		return { ...this.presentOrg(org), members, pendingInvitations };
	}

	async updateOrganization(
		orgId: string,
		actorUserId: string,
		input: UpdateOrganizationInput,
		sessionCreatedAt: Date | string,
	) {
		await this.requireStepUp(
			actorUserId,
			sessionCreatedAt,
			input.currentPassword,
		);
		const org = await this.requireActiveOrg(orgId);
		await this.requireOrgManager(orgId, actorUserId);

		if (input.slug && input.slug !== org.slug) {
			const existing = await this.prisma.organization.findUnique({
				where: { slug: input.slug },
				select: { id: true },
			});
			if (existing && existing.id !== orgId)
				throw new ConflictException('Slug j? est? em uso');
		}

		const updated = await this.prisma.organization.update({
			where: { id: orgId },
			data: {
				...(input.name !== undefined ? { name: input.name } : {}),
				...(input.slug !== undefined ? { slug: input.slug } : {}),
				...(input.logo !== undefined ? { logo: input.logo } : {}),
				...(input.billingEmail !== undefined
					? { billingEmail: input.billingEmail }
					: {}),
				...(input.phone !== undefined ? { phone: input.phone } : {}),
				...(input.taxId !== undefined ? { taxId: input.taxId } : {}),
				...(input.address !== undefined
					? { address: input.address }
					: {}),
				...(input.city !== undefined ? { city: input.city } : {}),
				...(input.country !== undefined
					? { country: input.country }
					: {}),
			},
			include: {
				_count: { select: { members: true, invitations: true } },
			},
		});
		await this.record('org.updated', actorUserId, orgId, {
			fields: Object.keys(input).filter((k) => k !== 'currentPassword'),
		});
		return this.presentOrg(updated);
	}

	async upsertOrganizationProfile(
		orgId: string,
		actorUserId: string,
		input: UpsertOrganizationProfileInput,
		sessionCreatedAt: Date | string,
	) {
		await this.requireStepUp(
			actorUserId,
			sessionCreatedAt,
			input.currentPassword,
		);
		const org = await this.requireActiveOrg(orgId);
		await this.requireOrgManager(orgId, actorUserId);

		const currentProfile = (org.profile ?? {}) as Record<string, unknown>;
		const nextProfile = { ...currentProfile };
		if (org.type === 'ADVERTISER' && input.advertiserProfile)
			nextProfile.advertiserProfile = {
				...(currentProfile.advertiserProfile &&
				typeof currentProfile.advertiserProfile === 'object'
					? (currentProfile.advertiserProfile as Record<
							string,
							unknown
						>)
					: {}),
				...input.advertiserProfile,
			};
		if (org.type === 'FLEET_PARTNER' && input.fleetProfile)
			nextProfile.fleetProfile = {
				...(currentProfile.fleetProfile &&
				typeof currentProfile.fleetProfile === 'object'
					? (currentProfile.fleetProfile as Record<string, unknown>)
					: {}),
				...input.fleetProfile,
			};
		if (org.type === 'ADVERTISER' && input.fleetProfile)
			throw new BadRequestException(
				'fleetProfile n?o se aplica a ADVERTISER',
			);
		if (org.type === 'FLEET_PARTNER' && input.advertiserProfile)
			throw new BadRequestException(
				'advertiserProfile n?o se aplica a FLEET_PARTNER',
			);

		const merged = {
			billingEmail:
				input.billingEmail !== undefined
					? input.billingEmail
					: org.billingEmail,
			phone: input.phone !== undefined ? input.phone : org.phone,
			taxId: input.taxId !== undefined ? input.taxId : org.taxId,
			address: input.address !== undefined ? input.address : org.address,
			city: input.city !== undefined ? input.city : org.city,
			country: input.country !== undefined ? input.country : org.country,
			profile: nextProfile,
		};
		const onboarding = this.computeOnboarding({
			...org,
			...merged,
			profile: nextProfile,
			_count: org._count,
		});

		const updated = await this.prisma.organization.update({
			where: { id: orgId },
			data: {
				...(input.billingEmail !== undefined
					? { billingEmail: input.billingEmail }
					: {}),
				...(input.phone !== undefined ? { phone: input.phone } : {}),
				...(input.taxId !== undefined ? { taxId: input.taxId } : {}),
				...(input.address !== undefined
					? { address: input.address }
					: {}),
				...(input.city !== undefined ? { city: input.city } : {}),
				...(input.country !== undefined
					? { country: input.country }
					: {}),
				profile: nextProfile as any,
				...(onboarding.steps.commonProfile &&
				(org.type === 'ADVERTISER'
					? onboarding.steps.advertiserProfile
					: onboarding.steps.fleetProfile)
					? {
							onboardingCompletedAt:
								org.onboardingCompletedAt ?? new Date(),
						}
					: {}),
			},
			include: {
				_count: { select: { members: true, invitations: true } },
			},
		});
		await this.record('org.profileUpdated', actorUserId, orgId, {
			type: org.type,
		});
		return this.presentOrg(updated);
	}

	async listMembers(orgId: string, userId: string, userRole?: string | null) {
		await this.requireOrg(orgId);
		if (!this.isGlobalAdmin(userRole))
			await this.requireMembership(orgId, userId);
		return this.prisma.member.findMany({
			where: { organizationId: orgId },
			include: {
				user: {
					select: {
						id: true,
						name: true,
						email: true,
						image: true,
						role: true,
						deletedAt: true,
					},
				},
			},
			orderBy: { createdAt: 'asc' },
		});
	}

	async inviteMember(
		orgId: string,
		actorUserId: string,
		input: InviteMemberInput,
		headers: Headers,
	) {
		const org = await this.requireActiveOrg(orgId);
		await this.requireOrgManager(orgId, actorUserId);
		this.assertRoleAllowedForType(org.type, input.role);
		const result = await this.callAuth(() =>
			this.auth.api.createInvitation({
				body: {
					email: input.email,
					role: input.role as any,
					organizationId: orgId,
				},
				headers,
			}),
		);
		await this.record('org.memberInvited', actorUserId, orgId, {
			email: input.email,
			role: input.role,
		});
		return result;
	}

	async updateMemberRole(
		orgId: string,
		actorUserId: string,
		memberId: string,
		input: UpdateMemberRoleInput,
		sessionCreatedAt: Date | string,
		headers: Headers,
	) {
		await this.requireStepUp(
			actorUserId,
			sessionCreatedAt,
			input.currentPassword,
		);
		const org = await this.requireActiveOrg(orgId);
		await this.requireOrgManager(orgId, actorUserId);
		const member = await this.prisma.member.findFirst({
			where: { id: memberId, organizationId: orgId },
		});
		if (!member) throw new NotFoundException('Membro n?o encontrado');
		this.assertRoleAllowedForType(org.type, input.role);
		if (member.role === 'owner' && input.role !== 'owner') {
			const owners = await this.prisma.member.count({
				where: { organizationId: orgId, role: 'owner' },
			});
			if (owners <= 1)
				throw new ConflictException(
					'A organiza??o precisa de pelo menos um owner',
				);
		}
		const result = await this.callAuth(() =>
			this.auth.api.updateMemberRole({
				body: {
					memberId,
					role: input.role as any,
					organizationId: orgId,
				},
				headers,
			}),
		);
		await this.record('org.memberRoleUpdated', actorUserId, orgId, {
			memberId,
			from: member.role,
			to: input.role,
		});
		return result;
	}

	async removeMember(
		orgId: string,
		actorUserId: string,
		memberId: string,
		sessionCreatedAt: Date | string,
		currentPassword: string | undefined,
		headers: Headers,
	) {
		await this.requireStepUp(
			actorUserId,
			sessionCreatedAt,
			currentPassword,
		);
		await this.requireActiveOrg(orgId);
		const actor = await this.requireOrgManager(orgId, actorUserId);
		const member = await this.prisma.member.findFirst({
			where: { id: memberId, organizationId: orgId },
		});
		if (!member) throw new NotFoundException('Membro n?o encontrado');
		if (member.role === 'owner')
			throw new ConflictException(
				'N?o podes remover o owner; transfere ownership primeiro',
			);
		if (member.userId === actorUserId && actor.role !== 'owner') {
			// allow self-leave through dedicated endpoint; admin/owner removing others is fine
		}
		const result = await this.callAuth(() =>
			this.auth.api.removeMember({
				body: { memberIdOrEmail: memberId, organizationId: orgId },
				headers,
			}),
		);
		await this.record('org.memberRemoved', actorUserId, orgId, {
			memberId,
			userId: member.userId,
			role: member.role,
		});
		return result;
	}

	async transferOwnership(
		orgId: string,
		actorUserId: string,
		input: TransferOwnershipInput,
		sessionCreatedAt: Date | string,
	) {
		await this.requireStepUp(
			actorUserId,
			sessionCreatedAt,
			input.currentPassword,
		);
		const org = await this.requireActiveOrg(orgId);
		const actor = await this.requireMembership(orgId, actorUserId);
		if (
			actor.role !== 'owner' &&
			!this.isGlobalAdmin(
				(
					await this.prisma.user.findUnique({
						where: { id: actorUserId },
						select: { role: true },
					})
				)?.role,
			)
		) {
			throw new ForbiddenException(
				'Apenas o owner pode transferir ownership',
			);
		}
		const target = await this.prisma.member.findFirst({
			where: { id: input.newOwnerMemberId, organizationId: orgId },
		});
		if (!target) throw new NotFoundException('Membro alvo n?o encontrado');
		if (target.userId === actorUserId)
			throw new BadRequestException('O membro alvo j? ? o actor');
		this.assertRoleAllowedForType(org.type, 'owner');

		await this.prisma.$transaction(async (tx) => {
			await tx.member.updateMany({
				where: { organizationId: orgId, role: 'owner' },
				data: { role: 'admin' },
			});
			await tx.member.update({
				where: { id: target.id },
				data: { role: 'owner' },
			});
		});
		await this.record('org.ownershipTransferred', actorUserId, orgId, {
			fromUserId: actorUserId,
			toMemberId: target.id,
			toUserId: target.userId,
		});
		return this.getOrganizationForMember(orgId, actorUserId);
	}

	async listInvitations(
		orgId: string,
		userId: string,
		userRole?: string | null,
	) {
		await this.requireOrg(orgId);
		if (!this.isGlobalAdmin(userRole))
			await this.requireOrgManager(orgId, userId);
		return this.prisma.invitation.findMany({
			where: { organizationId: orgId },
			include: {
				inviter: { select: { id: true, name: true, email: true } },
			},
			orderBy: { createdAt: 'desc' },
		});
	}

	async cancelInvitation(
		orgId: string,
		actorUserId: string,
		invitationId: string,
		headers: Headers,
	) {
		await this.requireActiveOrg(orgId);
		await this.requireOrgManager(orgId, actorUserId);
		const invitation = await this.prisma.invitation.findFirst({
			where: { id: invitationId, organizationId: orgId },
		});
		if (!invitation) throw new NotFoundException('Convite n?o encontrado');
		const result = await this.callAuth(() =>
			this.auth.api.cancelInvitation({ body: { invitationId }, headers }),
		);
		await this.record('org.invitationCancelled', actorUserId, orgId, {
			invitationId,
			email: invitation.email,
		});
		return result;
	}

	async resendInvitation(
		orgId: string,
		actorUserId: string,
		invitationId: string,
		headers: Headers,
	) {
		await this.requireActiveOrg(orgId);
		await this.requireOrgManager(orgId, actorUserId);
		const invitation = await this.prisma.invitation.findFirst({
			where: { id: invitationId, organizationId: orgId },
		});
		if (!invitation) throw new NotFoundException('Convite n?o encontrado');
		if (invitation.status !== 'pending')
			throw new BadRequestException(
				'S? convites pendentes podem ser reenviados',
			);
		// Better Auth n?o tem resend nativo simples; recriamos convite (cancel+invite) mantendo role/email.
		await this.callAuth(() =>
			this.auth.api.cancelInvitation({ body: { invitationId }, headers }),
		);
		const result = await this.callAuth(() =>
			this.auth.api.createInvitation({
				body: {
					email: invitation.email,
					role: (invitation.role ?? 'viewer') as any,
					organizationId: orgId,
				},
				headers,
			}),
		);
		await this.record('org.invitationResent', actorUserId, orgId, {
			previousInvitationId: invitationId,
			email: invitation.email,
			role: invitation.role,
		});
		return result;
	}

	async getMyOrganizationPermissions(orgId: string, userId: string) {
		const org = await this.requireOrg(orgId);
		const member = await this.requireMembership(orgId, userId);
		const orgPermissionsMap: Record<
			string,
			Record<string, readonly string[]>
		> = {
			owner: {
				organization: ['read', 'update', 'delete'],
				member: ['read', 'create', 'update', 'delete'],
				campaign: ['read', 'create', 'update', 'delete'],
				creative: ['read', 'create', 'update', 'delete'],
				invoice: ['read', 'pay'],
				payment: ['read', 'create'],
				fleet: ['read', 'update'],
				report: ['read'],
			},
			admin: {
				organization: ['read', 'update'],
				member: ['read', 'create', 'update', 'delete'],
				campaign: ['read', 'create', 'update', 'delete'],
				creative: ['read', 'create', 'update', 'delete'],
				invoice: ['read', 'pay'],
				payment: ['read', 'create'],
				fleet: ['read', 'update'],
				report: ['read'],
			},
			campaign_manager: {
				campaign: ['read', 'create', 'update'],
				creative: ['read', 'create', 'update'],
				report: ['read'],
			},
			billing_manager: {
				invoice: ['read', 'pay'],
				payment: ['read', 'create'],
				report: ['read'],
			},
			fleet_supervisor: { fleet: ['read'], report: ['read'] },
			viewer: {
				organization: ['read'],
				campaign: ['read'],
				creative: ['read'],
				invoice: ['read'],
				fleet: ['read'],
				report: ['read'],
			},
		};
		const role = member.role;
		const type = org.type;
		return {
			organizationId: orgId,
			organizationType: type,
			role,
			permissions: orgPermissionsMap[role] ?? {},
			capabilities: {
				canManageOrganization: ['owner', 'admin'].includes(role),
				canManageMembers: ['owner', 'admin'].includes(role),
				canManageCampaigns:
					type === 'ADVERTISER' &&
					['owner', 'admin', 'campaign_manager'].includes(role),
				canManageCreatives:
					type === 'ADVERTISER' &&
					['owner', 'admin', 'campaign_manager'].includes(role),
				canManageBilling:
					type === 'ADVERTISER' &&
					['owner', 'admin', 'billing_manager'].includes(role),
				canManageFleet:
					type === 'FLEET_PARTNER' &&
					['owner', 'admin', 'fleet_supervisor'].includes(role),
				canViewReports: true,
			},
		};
	}

	// ------------------------------------------------------------------- admin

	async listOrganizationsAdmin(query: ListOrganizationsAdminQuery) {
		const and: Prisma.OrganizationWhereInput[] = [];
		if (query.search) {
			const or: Prisma.OrganizationWhereInput[] = [
				{ name: { contains: query.search, mode: 'insensitive' } },
				{ slug: { contains: query.search, mode: 'insensitive' } },
				{ taxId: { contains: query.search, mode: 'insensitive' } },
			];
			if (/^[0-9a-f-]{36}$/i.test(query.search))
				or.push({ id: query.search });
			and.push({ OR: or });
		}
		if (query.status === 'deleted') and.push({ deletedAt: { not: null } });
		if (query.status === 'suspended')
			and.push({ deletedAt: null, suspendedAt: { not: null } });
		if (query.status === 'active')
			and.push({ deletedAt: null, suspendedAt: null });
		const where: Prisma.OrganizationWhereInput = {
			...(query.type ? { type: query.type } : {}),
			...(and.length ? { AND: and } : {}),
		};
		const skip = (query.page - 1) * query.pageSize;
		const [total, items] = await this.prisma.$transaction([
			this.prisma.organization.count({ where }),
			this.prisma.organization.findMany({
				where,
				include: {
					_count: {
						select: {
							members: true,
							invitations: true,
							vehicles: true,
							campaigns: true,
						},
					},
				},
				orderBy: { [query.sortBy]: query.sortOrder },
				skip,
				take: query.pageSize,
			}),
		]);
		return {
			items: items.map((o) => ({
				...o,
				status: o.deletedAt
					? 'deleted'
					: o.suspendedAt
						? 'suspended'
						: 'active',
			})),
			total,
			page: query.page,
			pageSize: query.pageSize,
			totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
		};
	}

	async getOrganizationAdmin(id: string) {
		const org = await this.prisma.organization.findUnique({
			where: { id },
			include: {
				_count: {
					select: {
						members: true,
						invitations: true,
						vehicles: true,
						campaigns: true,
						creatives: true,
					},
				},
			},
		});
		if (!org) throw new NotFoundException('Organiza??o n?o encontrada');
		const [members, invitations, auditLogs] = await Promise.all([
			this.prisma.member.findMany({
				where: { organizationId: id },
				include: {
					user: {
						select: {
							id: true,
							name: true,
							email: true,
							role: true,
						},
					},
				},
				orderBy: { createdAt: 'asc' },
			}),
			this.prisma.invitation.findMany({
				where: { organizationId: id },
				orderBy: { createdAt: 'desc' },
				take: 20,
			}),
			this.prisma.auditLog.findMany({
				where: { targetType: 'Organization', targetId: id },
				orderBy: { createdAt: 'desc' },
				take: 20,
			}),
		]);
		return {
			...org,
			status: org.deletedAt
				? 'deleted'
				: org.suspendedAt
					? 'suspended'
					: 'active',
			onboarding: this.computeOnboarding(org as any),
			members,
			invitations,
			recentAuditLogs: auditLogs,
		};
	}

	async updateOrganizationAdmin(
		actorUserId: string,
		id: string,
		input: AdminUpdateOrganizationInput,
	) {
		await this.requireOrg(id, { includeDeleted: true });
		if (input.slug) {
			const existing = await this.prisma.organization.findUnique({
				where: { slug: input.slug },
				select: { id: true },
			});
			if (existing && existing.id !== id)
				throw new ConflictException('Slug j? est? em uso');
		}
		const updated = await this.prisma.organization.update({
			where: { id },
			data: { ...input } as any,
			include: {
				_count: { select: { members: true, invitations: true } },
			},
		});
		await this.record('org.updatedByAdmin', actorUserId, id, {
			fields: Object.keys(input),
		});
		return this.presentOrg(updated);
	}

	async suspendOrganizationAdmin(
		actorUserId: string,
		id: string,
		reason?: string,
	) {
		await this.requireOrg(id);
		const updated = await this.prisma.organization.update({
			where: { id },
			data: { suspendedAt: new Date(), suspensionReason: reason ?? null },
			include: {
				_count: { select: { members: true, invitations: true } },
			},
		});
		await this.record('org.suspended', actorUserId, id, { reason });
		return this.presentOrg(updated);
	}

	async unsuspendOrganizationAdmin(actorUserId: string, id: string) {
		await this.requireOrg(id);
		const updated = await this.prisma.organization.update({
			where: { id },
			data: { suspendedAt: null, suspensionReason: null },
			include: {
				_count: { select: { members: true, invitations: true } },
			},
		});
		await this.record('org.unsuspended', actorUserId, id);
		return this.presentOrg(updated);
	}

	async softDeleteOrganizationAdmin(actorUserId: string, id: string) {
		const org = await this.requireOrg(id);
		const suffix = `:deleted:${id}`;
		const updated = await this.prisma.organization.update({
			where: { id },
			data: {
				deletedAt: new Date(),
				suspendedAt: org.suspendedAt ?? new Date(),
				suspensionReason: org.suspensionReason ?? 'soft-deleted',
				slug: org.slug.endsWith(suffix)
					? org.slug
					: `${org.slug}${suffix}`,
			},
			include: {
				_count: { select: { members: true, invitations: true } },
			},
		});
		await this.record('org.softDeleted', actorUserId, id, {
			previousSlug: org.slug,
		});
		return this.presentOrg(updated);
	}

	async restoreOrganizationAdmin(actorUserId: string, id: string) {
		const org = await this.requireOrg(id, { includeDeleted: true });
		if (!org.deletedAt)
			throw new BadRequestException('Organiza??o n?o est? apagada');
		const suffix = `:deleted:${id}`;
		const restoredSlug = org.slug.endsWith(suffix)
			? org.slug.slice(0, -suffix.length)
			: org.slug;
		const existing = await this.prisma.organization.findUnique({
			where: { slug: restoredSlug },
			select: { id: true },
		});
		if (existing && existing.id !== id)
			throw new ConflictException('Slug original j? est? em uso');
		const updated = await this.prisma.organization.update({
			where: { id },
			data: {
				deletedAt: null,
				suspendedAt: null,
				suspensionReason: null,
				slug: restoredSlug,
			},
			include: {
				_count: { select: { members: true, invitations: true } },
			},
		});
		await this.record('org.restored', actorUserId, id, {
			slug: restoredSlug,
		});
		return this.presentOrg(updated);
	}
}
