import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
	HttpException,
	Injectable,
	NotFoundException,
} from '@nestjs/common';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AuthService } from '@thallesp/nestjs-better-auth';
import { verifyPassword } from 'better-auth/crypto';
import sharp from 'sharp';
import { AuditService } from '../audit/audit.service.js';
import type { Auth } from '../auth/auth.js';
import {
	isMemberRoleAllowedForOrganizationType,
	organizationPermissionsMap,
} from '../auth/access-control/index.js';
import type { Prisma } from '../generated/prisma/client.js';
import { generateUuidV7 } from '../common/ids.js';
import { R2StorageService } from '../media/r2.storage.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
	AdminUpdateOrganizationInput,
	InviteMemberInput,
	ListOrganizationsAdminQuery,
	TransferOwnershipInput,
	UpdateMemberRoleInput,
	UpdateOrganizationInput,
	UpsertAdvertiserBillingProfileInput,
	UpsertFleetPayoutProfileInput,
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
		private readonly r2: R2StorageService,
		private readonly notifications: NotificationsService,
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
						'Erro de organização',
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
				// Todas as acções deste serviço têm como alvo a própria
				// organização: gravar organizationId para o rastreio por
				// organização não depender só do par targetType/targetId.
				organizationId: targetId,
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
					'Esta conta não tem senha local; reautentica-te para continuar',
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
					'Step-up necessário: confirma a senha actual ou reautentica-te recentemente',
				code: 'STEP_UP_REQUIRED',
			});
		}
		throw new ForbiddenException({
			message:
				'Step-up necessário: reautentica-te recentemente para continuar',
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
		if (!org) throw new NotFoundException('Organização não encontrada');
		return org;
	}

	private async requireActiveOrg(id: string) {
		const org = await this.requireOrg(id);
		if (org.suspendedAt)
			throw new ForbiddenException('Organização suspensa');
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
			throw new ForbiddenException('Não pertences a esta organização');
		return member;
	}

	private async requireOrgManager(organizationId: string, userId: string) {
		const member = await this.requireMembership(organizationId, userId);
		if (!['owner', 'admin'].includes(member.role))
			throw new ForbiddenException('Apenas owner/admin da organização');
		return member;
	}

	private isGlobalAdmin(role: string | null | undefined) {
		return role === 'ADMIN';
	}

	private assertRoleAllowedForType(type: string, role: string) {
		if (!isMemberRoleAllowedForOrganizationType(type, role)) {
			throw new BadRequestException(
				`Role ${role} não é permitido para organização ${type}`,
			);
		}
	}

	/**
	 * Mascara o número de conta de payout no perfil antes de qualquer
	 * resposta HTTP: substitui `payoutAccountNumber` por
	 * `payoutAccountNumberMasked` e remove o valor em claro. O valor em
	 * repouso continua em `Organization.profile` (JSON) para uso interno
	 * (ex.: pagamentos), mas nunca sai pela API.
	 */
	private sanitizeOrganizationProfile(profile: unknown): unknown {
		if (!profile || typeof profile !== 'object') return profile;
		const source = profile as Record<string, any>;
		const payout = source.fleetPayout as Record<string, any> | undefined;
		if (!payout || typeof payout !== 'object') return profile;
		const account = payout.payoutAccountNumber;
		if (typeof account !== 'string' || !account) return profile;
		const { payoutAccountNumber: _removed, ...rest } = payout;
		return {
			...source,
			fleetPayout: {
				...rest,
				payoutAccountNumberMasked: this.maskAccount(account),
			},
		};
	}

	private presentOrg(org: OrgWithCounts) {
		return {
			...org,
			profile: this.sanitizeOrganizationProfile(org.profile),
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
				throw new ConflictException('Slug já está em uso');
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
				'fleetProfile não se aplica a ADVERTISER',
			);
		if (org.type === 'FLEET_PARTNER' && input.advertiserProfile)
			throw new BadRequestException(
				'advertiserProfile não se aplica a FLEET_PARTNER',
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
		const invitedUser = await this.prisma.user.findUnique({
			where: { email: input.email },
			select: { id: true },
		});
		if (invitedUser) {
			const invitationId = (result as { id?: string } | null)?.id;
			await this.notifications.createForUser(invitedUser.id, {
				type: 'SYSTEM',
				title: 'Convite para organização',
				body: `Foi convidado para aderir à organização ${org.name}.`,
				link: invitationId
					? `/app/convites?convite=${invitationId}`
					: '/app/convites',
				organizationId: orgId,
			});
		}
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
		if (!member) throw new NotFoundException('Membro não encontrado');
		this.assertRoleAllowedForType(org.type, input.role);
		if (member.role === 'owner' && input.role !== 'owner') {
			const owners = await this.prisma.member.count({
				where: { organizationId: orgId, role: 'owner' },
			});
			if (owners <= 1)
				throw new ConflictException(
					'A organização precisa de pelo menos um owner',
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
		await this.requireOrgManager(orgId, actorUserId);
		const member = await this.prisma.member.findFirst({
			where: { id: memberId, organizationId: orgId },
		});
		if (!member) throw new NotFoundException('Membro não encontrado');
		if (member.role === 'owner')
			throw new ConflictException(
				'Não podes remover o owner; transfere ownership primeiro',
			);
		// Self-leave existe noutro endpoint; aqui um manager pode remover
		// outros membros (o owner está protegido acima).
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
		if (!target) throw new NotFoundException('Membro alvo não encontrado');
		if (target.userId === actorUserId)
			throw new BadRequestException('O membro alvo já é o actor');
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
		if (!invitation) throw new NotFoundException('Convite não encontrado');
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
		if (!invitation) throw new NotFoundException('Convite não encontrado');
		if (invitation.status !== 'pending')
			throw new BadRequestException(
				'Só convites pendentes podem ser reenviados',
			);
		// Better Auth não tem resend nativo simples; recriamos convite
		// (cancel+invite) mantendo role/email. Se a criação do novo convite
		// falhar depois do cancel, tentamos repor o convite original para
		// não perder o convite silenciosamente (o novo pode ter outro
		// expiry/id, mas email/role/org ficam equivalentes).
		await this.callAuth(() =>
			this.auth.api.cancelInvitation({ body: { invitationId }, headers }),
		);
		let result: unknown;
		try {
			result = await this.callAuth(() =>
				this.auth.api.createInvitation({
					body: {
						email: invitation.email,
						role: (invitation.role ?? 'viewer') as any,
						organizationId: orgId,
					},
					headers,
				}),
			);
		} catch (error) {
			let restored = false;
			try {
				await this.callAuth(() =>
					this.auth.api.createInvitation({
						body: {
							email: invitation.email,
							role: (invitation.role ?? 'viewer') as any,
							organizationId: orgId,
						},
						headers,
					}),
				);
				restored = true;
			} catch {
				restored = false;
			}
			await this.record(
				'org.invitationResendFailed',
				actorUserId,
				orgId,
				{
					previousInvitationId: invitationId,
					email: invitation.email,
					role: invitation.role,
					restored,
					error:
						error instanceof Error ? error.message : String(error),
				},
			);
			throw error;
		}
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
		const role = member.role;
		const type = org.type;
		return {
			organizationId: orgId,
			organizationType: type,
			role,
			permissions: organizationPermissionsMap[role] ?? {},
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

	private assertLogoR2(): void {
		if (!this.r2.isConfigured || !this.r2.publicUrl('logo-probe')) {
			throw new HttpException(
				{
					statusCode: 503,
					message:
						'Logo requer R2 configurado com URL pública (R2_PUBLIC_BASE_URL)',
				},
				503,
			);
		}
	}

	async createLogoUpload(
		orgId: string,
		actorUserId: string,
		_filename: string,
		mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
		_fileSizeBytes: number,
	) {
		this.assertLogoR2();
		const org = await this.requireActiveOrg(orgId);
		await this.requireOrgManager(orgId, actorUserId);
		const ext =
			{ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[
				mimeType
			] ?? 'jpg';
		const key = `org-logos/${org.id}/${generateUuidV7()}.${ext}`;
		const presigned = await this.r2.createPresignedPut(key, mimeType);
		return {
			logoKey: key,
			uploadUrl: presigned.url,
			expiresIn: presigned.expiresIn,
		};
	}

	async confirmLogo(
		orgId: string,
		actorUserId: string,
		key: string,
		sessionCreatedAt: Date | string,
		currentPassword?: string,
	) {
		this.assertLogoR2();
		await this.requireStepUp(
			actorUserId,
			sessionCreatedAt,
			currentPassword,
		);
		const org = await this.requireActiveOrg(orgId);
		await this.requireOrgManager(orgId, actorUserId);
		const prefix = `org-logos/${orgId}/`;
		if (!key.startsWith(prefix) || key.includes('..')) {
			throw new BadRequestException(
				'Chave de logo inválida para esta organização',
			);
		}
		const head = await this.r2.headObject('raw', key);
		if (!head)
			throw new BadRequestException('Ficheiro ainda não está no R2');
		if (head.contentLength > 5 * 1024 * 1024)
			throw new BadRequestException('Logo excede o limite de 5 MB');
		const contentType = head.contentType
			?.split(';')[0]
			?.trim()
			.toLowerCase();
		if (
			!contentType ||
			!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)
		) {
			throw new BadRequestException('Logo tem de ser JPEG, PNG ou WebP');
		}
		const workDir = await mkdtemp(join(tmpdir(), 'taximidia-org-logo-'));
		let readyKey: string;
		try {
			const inputPath = join(workDir, 'source');
			await this.r2.downloadToFile(
				'raw',
				key,
				inputPath,
				5 * 1024 * 1024,
			);
			const processed = await sharp(inputPath, { failOn: 'error' })
				.rotate()
				.resize(512, 512, { fit: 'cover' })
				.jpeg({ quality: 85, mozjpeg: true })
				.toBuffer();
			readyKey = `org-logos/${orgId}/${generateUuidV7()}.jpg`;
			await this.r2.putObject('ready', readyKey, processed, 'image/jpeg');
		} finally {
			await rm(workDir, { recursive: true, force: true });
		}
		const updated = await this.prisma.organization.update({
			where: { id: orgId },
			data: { logoKey: readyKey, logo: this.r2.publicUrl(readyKey) },
			include: {
				_count: { select: { members: true, invitations: true } },
			},
		});
		await this.r2.deleteObjects('raw', [key]).catch(() => undefined);
		if (org.logoKey && org.logoKey !== readyKey) {
			await this.r2
				.deleteObjects('ready', [org.logoKey])
				.catch(() => undefined);
		}
		await this.record('org.logoUpdated', actorUserId, orgId, {
			logoKey: readyKey,
		});
		return this.presentOrg(updated);
	}

	async deleteLogo(
		orgId: string,
		actorUserId: string,
		sessionCreatedAt: Date | string,
		currentPassword?: string,
	) {
		this.assertLogoR2();
		await this.requireStepUp(
			actorUserId,
			sessionCreatedAt,
			currentPassword,
		);
		const org = await this.requireActiveOrg(orgId);
		await this.requireOrgManager(orgId, actorUserId);
		if (org.logoKey) {
			await this.r2
				.deleteObjects('ready', [org.logoKey])
				.catch(() => undefined);
		}
		const updated = await this.prisma.organization.update({
			where: { id: orgId },
			data: { logoKey: null, logo: null },
			include: {
				_count: { select: { members: true, invitations: true } },
			},
		});
		await this.record('org.logoDeleted', actorUserId, orgId, {
			hadLogoKey: Boolean(org.logoKey),
		});
		return this.presentOrg(updated);
	}

	private maskAccount(value: string) {
		const trimmed = value.trim();
		if (trimmed.length <= 4) return '****';
		return `${'*'.repeat(Math.max(0, trimmed.length - 4))}${trimmed.slice(-4)}`;
	}

	async getOrganizationProfile(
		orgId: string,
		userId: string,
		userRole?: string | null,
	) {
		const org = await this.requireOrg(orgId);
		if (!this.isGlobalAdmin(userRole))
			await this.requireMembership(orgId, userId);
		const profile = (org.profile ?? {}) as Record<string, any>;
		const payout = profile.fleetPayout as Record<string, any> | undefined;
		return {
			organizationId: org.id,
			type: org.type,
			common: {
				name: org.name,
				slug: org.slug,
				billingEmail: org.billingEmail,
				phone: org.phone,
				taxId: org.taxId,
				address: org.address,
				city: org.city,
				country: org.country,
			},
			advertiserProfile: profile.advertiserProfile ?? null,
			advertiserBilling: profile.advertiserBilling ?? null,
			fleetProfile: profile.fleetProfile ?? null,
			fleetPayout: payout
				? {
						...payout,
						payoutAccountNumberMasked: this.maskAccount(
							String(payout.payoutAccountNumber ?? ''),
						),
						payoutAccountNumber: undefined,
					}
				: null,
			onboarding: this.computeOnboarding(org),
		};
	}

	async upsertAdvertiserBillingProfile(
		orgId: string,
		actorUserId: string,
		input: UpsertAdvertiserBillingProfileInput,
		sessionCreatedAt: Date | string,
	) {
		await this.requireStepUp(
			actorUserId,
			sessionCreatedAt,
			input.currentPassword,
		);
		const org = await this.requireActiveOrg(orgId);
		await this.requireOrgManager(orgId, actorUserId);
		if (org.type !== 'ADVERTISER')
			throw new BadRequestException(
				'Perfil de faturação é apenas para ADVERTISER',
			);
		const currentProfile = (org.profile ?? {}) as Record<string, unknown>;
		const advertiserBilling = {
			legalName: input.legalName,
			taxId: input.taxId,
			billingEmail: input.billingEmail,
			phone: input.phone ?? null,
			address: input.address,
			city: input.city,
			country: input.country,
			poNumber: input.poNumber ?? null,
			invoiceNotes: input.invoiceNotes ?? null,
			updatedAt: new Date().toISOString(),
		};
		const prevAdvertiser = (currentProfile.advertiserProfile ??
			{}) as Record<string, unknown>;
		const nextProfile = {
			...currentProfile,
			advertiserBilling,
			advertiserProfile: {
				...prevAdvertiser,
				companyName: input.legalName,
			},
		};
		await this.prisma.organization.update({
			where: { id: orgId },
			data: {
				taxId: input.taxId,
				billingEmail: input.billingEmail,
				phone: input.phone ?? org.phone,
				address: input.address,
				city: input.city,
				country: input.country,
				profile: nextProfile as any,
				onboardingCompletedAt: org.onboardingCompletedAt ?? new Date(),
			},
			include: {
				_count: { select: { members: true, invitations: true } },
			},
		});
		await this.record('org.billingProfileUpdated', actorUserId, orgId, {
			type: org.type,
		});
		return this.getOrganizationProfile(orgId, actorUserId);
	}

	async upsertFleetPayoutProfile(
		orgId: string,
		actorUserId: string,
		input: UpsertFleetPayoutProfileInput,
		sessionCreatedAt: Date | string,
	) {
		await this.requireStepUp(
			actorUserId,
			sessionCreatedAt,
			input.currentPassword,
		);
		const org = await this.requireActiveOrg(orgId);
		await this.requireOrgManager(orgId, actorUserId);
		if (org.type !== 'FLEET_PARTNER')
			throw new BadRequestException(
				'Perfil de payout é apenas para FLEET_PARTNER',
			);
		const currentProfile = (org.profile ?? {}) as Record<string, unknown>;
		const fleetPayout = {
			legalName: input.legalName,
			taxId: input.taxId,
			contactEmail: input.contactEmail ?? null,
			phone: input.phone ?? null,
			address: input.address ?? null,
			city: input.city ?? null,
			country: input.country,
			payoutMethod: input.payoutMethod,
			payoutBeneficiaryName: input.payoutBeneficiaryName,
			payoutAccountNumber: input.payoutAccountNumber,
			payoutBankName: input.payoutBankName ?? null,
			payoutNotes: input.payoutNotes ?? null,
			verificationStatus: 'PENDING_VERIFICATION',
			updatedAt: new Date().toISOString(),
		};
		const prevFleet = (currentProfile.fleetProfile ?? {}) as Record<
			string,
			unknown
		>;
		const nextProfile = {
			...currentProfile,
			fleetPayout,
			fleetProfile: {
				...prevFleet,
				operatorName: input.legalName,
			},
		};
		await this.prisma.organization.update({
			where: { id: orgId },
			data: {
				taxId: input.taxId,
				billingEmail: input.contactEmail ?? org.billingEmail,
				phone: input.phone ?? org.phone,
				address: input.address ?? org.address,
				city: input.city ?? org.city,
				country: input.country,
				profile: nextProfile as any,
				onboardingCompletedAt: org.onboardingCompletedAt ?? new Date(),
			},
			include: {
				_count: { select: { members: true, invitations: true } },
			},
		});
		await this.record('org.payoutProfileUpdated', actorUserId, orgId, {
			type: org.type,
			payoutMethod: input.payoutMethod,
		});
		return this.getOrganizationProfile(orgId, actorUserId);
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
				profile: this.sanitizeOrganizationProfile(o.profile),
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
		if (!org) throw new NotFoundException('Organização não encontrada');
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
				where: {
					OR: [
						{ organizationId: id },
						{ targetType: 'Organization', targetId: id },
					],
				},
				include: {
					actor: {
						select: { id: true, name: true, email: true },
					},
					organization: {
						select: { id: true, name: true, type: true },
					},
				},
				orderBy: { createdAt: 'desc' },
				take: 20,
			}),
		]);
		return {
			...org,
			profile: this.sanitizeOrganizationProfile(org.profile),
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
				throw new ConflictException('Slug já está em uso');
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
			throw new BadRequestException('Organização não está apagada');
		const suffix = `:deleted:${id}`;
		const restoredSlug = org.slug.endsWith(suffix)
			? org.slug.slice(0, -suffix.length)
			: org.slug;
		const existing = await this.prisma.organization.findUnique({
			where: { slug: restoredSlug },
			select: { id: true },
		});
		if (existing && existing.id !== id)
			throw new ConflictException('Slug original já está em uso');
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
