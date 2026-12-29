import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
	HttpException,
	Injectable,
	Logger,
	NotFoundException,
	ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthService } from '@thallesp/nestjs-better-auth';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import sharp from 'sharp';
import { AuditService } from '../audit/audit.service.js';
import { generateUuidV7 } from '../common/ids.js';
import type { Env } from '../config/env.validation.js';
import type { Auth } from '../auth/auth.js';
import {
	globalPermissionsMap,
	organizationPermissionsMap,
	staffGlobalRoles,
} from '../auth/access-control/index.js';
import type { Prisma } from '../generated/prisma/client.js';
import { R2StorageService } from '../media/r2.storage.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { renderBrandedEmail } from '../notifications/email-template.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { parseUserAgent } from './user-agent.js';
import {
	AVATAR_MAX_BYTES,
	type ChangePasswordInput,
	type ConfirmAvatarInput,
	type CreateAdminUserInput,
	type CreateAvatarUploadInput,
	type LinkAccountInput,
	type ListAdminUsersQuery,
	type UpdateAdminUserInput,
	type UpdateMeInput,
} from './users.schemas.js';

type UserRow = Awaited<ReturnType<PrismaService['user']['findFirst']>>;

const AVATAR_EXTENSION: Record<string, string> = {
	'image/jpeg': 'jpg',
	'image/png': 'png',
	'image/webp': 'webp',
};

// Deve manter-se alinhado com session.freshAge no createAuth().
const SESSION_FRESH_AGE_MS = 15 * 60 * 1000;

@Injectable()
export class UsersService {
	private readonly logger = new Logger(UsersService.name);

	constructor(
		private readonly prisma: PrismaService,
		private readonly auth: AuthService<Auth>,
		private readonly audit: AuditService,
		private readonly notifications: NotificationsService,
		private readonly r2: R2StorageService,
		private readonly config: ConfigService<Env, true>,
	) {}

	// ---------------------------------------------------------------- helpers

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
						'Erro de autenticação',
					status,
				);
			}
			throw error;
		}
	}

	private async requireUser(
		id: string,
		options: { includeDeleted?: boolean } = {},
	) {
		const user = await this.prisma.user.findFirst({
			where: {
				id,
				...(options.includeDeleted ? {} : { deletedAt: null }),
			},
		});
		if (!user) throw new NotFoundException('Utilizador não encontrado');
		return user;
	}

	private presentUser<
		T extends { avatarKey?: string | null; image?: string | null },
	>(user: T): T & { avatarUrl: string | null } {
		return {
			...user,
			avatarUrl: user.avatarKey
				? this.r2.publicUrl(user.avatarKey)
				: (user.image ?? null),
		};
	}

	private async record(
		action: string,
		actorUserId: string | null,
		targetId: string,
		metadata?: Record<string, unknown>,
	): Promise<void> {
		await this.audit
			.record({
				actorUserId,
				// Acções de utilizador ligadas a uma organização (convites,
				// sair da org, troca de org activa) trazem-na em metadata;
				// propagá-la para a coluna permite o rastreio por org.
				organizationId:
					typeof metadata?.organizationId === 'string'
						? metadata.organizationId
						: null,
				action,
				targetType: 'User',
				targetId,
				metadata,
			})
			.catch(() => undefined);
	}

	private async notify(
		to: string,
		subject: string,
		text: string,
		seed: string,
		userId: string,
	): Promise<void> {
		const jobId = createHash('sha256')
			.update(seed)
			.digest('hex')
			.slice(0, 24);
		const siteUrl =
			this.config.get('PUBLIC_SITE_URL', { infer: true }) ??
			this.config.get('BETTER_AUTH_URL', { infer: true });
		const html = renderBrandedEmail({
			siteUrl,
			title: subject,
			preheader: text,
			contentHtml: `<p style="margin:0;">${text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)}</p>`,
			footerNote: 'Este é um aviso automático de segurança da sua conta.',
		});
		await this.notifications
			.enqueueEmail(
				{
					to,
					subject,
					text,
					html,
				},
				`user-security-${jobId}`,
			)
			.catch((error: unknown) => {
				this.logger.warn(
					`Falha a enfileirar email de segurança para ${to}: ${error instanceof Error ? error.message : String(error)}`,
				);
			});
		await this.notifications
			.createForUser(userId, {
				type: 'SYSTEM',
				title: 'Notificação de segurança',
				body: text,
				link: `/users/me/notifications`,
			})
			.catch((err) => {
				this.logger.error(
					`Falha a criar notificação in-app para ${userId}: ${err instanceof Error ? err.message : String(err)}`,
				);
			});
	}

	private get googleConfigured(): boolean {
		return Boolean(
			this.config.get('GOOGLE_CLIENT_ID', { infer: true }) &&
			this.config.get('GOOGLE_CLIENT_SECRET', { infer: true }),
		);
	}

	private isSessionFresh(sessionCreatedAt: Date | string): boolean {
		const createdAt = new Date(sessionCreatedAt).getTime();
		return Date.now() - createdAt < SESSION_FRESH_AGE_MS;
	}

	async stepUp(userId: string, currentPassword: string) {
		const account = await this.prisma.account.findFirst({
			where: { userId, providerId: 'credential' },
			select: { password: true },
		});
		if (!account?.password) {
			throw new BadRequestException(
				'Esta conta não tem senha local; usa reautenticação pelo provedor',
			);
		}
		const valid = await verifyPassword({
			hash: account.password,
			password: currentPassword,
		});
		if (!valid) {
			throw new ForbiddenException('Senha actual incorrecta');
		}
		await this.record('user.stepUpVerified', userId, userId);
		return { ok: true, freshForSeconds: SESSION_FRESH_AGE_MS / 1000 };
	}

	/**
	 * Step-up: exige sessão recente ou confirmação da senha actual.
	 * Usado em ações sensíveis para reduzir risco de sessão roubada.
	 */
	private async requireStepUp(
		userId: string,
		sessionCreatedAt: Date | string,
		currentPassword?: string,
	): Promise<void> {
		if (this.isSessionFresh(sessionCreatedAt)) return;

		const account = await this.prisma.account.findFirst({
			where: { userId, providerId: 'credential' },
			select: { password: true },
		});

		if (currentPassword) {
			if (!account?.password) {
				throw new BadRequestException(
					'Esta conta não tem senha local; reautentica-te para continuar',
				);
			}
			const valid = await verifyPassword({
				hash: account.password,
				password: currentPassword,
			});
			if (!valid) {
				throw new ForbiddenException('Senha actual incorrecta');
			}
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

	// ------------------------------------------------------------ conta própria

	async getMe(userId: string, activeOrganizationId?: string | null) {
		const user = await this.requireUser(userId);
		const [memberships, accounts, activeSessions, pendingInvites] =
			await Promise.all([
				this.prisma.member.findMany({
					where: { userId, organization: { deletedAt: null } },
					include: {
						organization: {
							select: {
								id: true,
								name: true,
								slug: true,
								type: true,
								logo: true,
							},
						},
					},
					orderBy: { createdAt: 'asc' },
				}),
				this.prisma.account.findMany({
					where: { userId },
					select: {
						id: true,
						providerId: true,
						createdAt: true,
						updatedAt: true,
					},
					orderBy: { createdAt: 'asc' },
				}),
				this.prisma.session.count({
					where: { userId, expiresAt: { gt: new Date() } },
				}),
				this.prisma.invitation.count({
					where: { email: user.email, status: 'pending' },
				}),
			]);

		const resolvedActiveOrganizationId =
			activeOrganizationId == null
				? (memberships[0]?.organizationId ?? null)
				: memberships.some(
							(m) => m.organizationId === activeOrganizationId,
					  )
					? activeOrganizationId
					: null;

		const organizations = memberships.map((member) => ({
			organization: member.organization,
			role: member.role,
			joinedAt: member.createdAt,
			isActive: member.organization.id === resolvedActiveOrganizationId,
		}));

		const activeOrganization =
			organizations.find((item) => item.isActive) ??
			(activeOrganizationId == null ? (organizations[0] ?? null) : null);

		return {
			...this.presentUser(user),
			organizations,
			activeOrganization,
			// Se a organização activa foi soft-deleted, deixa de existir
			// para o utilizador: reporta null em vez do id ecoado.
			activeOrganizationId: activeOrganization?.organization.id ?? null,
			accounts,
			activeSessions,
			pendingInvitations: pendingInvites,
			onboarding: {
				completed:
					user.emailVerified &&
					Boolean(user.name?.trim()) &&
					(memberships.length > 0 || pendingInvites === 0),
				steps: {
					emailVerified: user.emailVerified,
					profileCompleted: Boolean(user.name?.trim()),
					hasOrganization: memberships.length > 0,
					hasPendingInvitations: pendingInvites > 0,
				},
			},
		};
	}
	async getMyPermissions(
		userId: string,
		activeOrganizationId?: string | null,
	) {
		const user = await this.requireUser(userId);
		const memberships = await this.prisma.member.findMany({
			where: { userId, organization: { deletedAt: null } },
			include: {
				organization: {
					select: { id: true, name: true, slug: true, type: true },
				},
			},
			orderBy: { createdAt: 'asc' },
		});

		const role = (user.role ?? 'USER') as string;
		const activeMembership =
			memberships.find(
				(m) => m.organizationId === activeOrganizationId,
			) ?? null;
		const activeOrgRole = activeMembership?.role ?? null;

		return {
			global: {
				role,
				isStaff: (staffGlobalRoles as readonly string[]).includes(role),
				permissions: globalPermissionsMap[role] ?? {},
			},
			organization: {
				activeOrganizationId: activeMembership?.organizationId ?? null,
				activeRole: activeOrgRole,
				permissions: activeOrgRole
					? (organizationPermissionsMap[activeOrgRole] ?? null)
					: null,
				memberships: memberships.map((m) => ({
					organizationId: m.organizationId,
					organizationType: m.organization.type,
					role: m.role,
					permissions: organizationPermissionsMap[m.role] ?? {},
				})),
			},
			capabilities: {
				canManageUsers: role === 'ADMIN',
				canReviewCreative: role === 'ADMIN' || role === 'MODERATOR',
				canReviewCampaign: role === 'ADMIN' || role === 'MODERATOR',
				canManageFleet: role === 'ADMIN' || role === 'FLEET_MANAGER',
				canManageFinance: role === 'ADMIN' || role === 'FINANCE',
				canViewAuditLog: (
					staffGlobalRoles as readonly string[]
				).includes(role),
				canChangeOwnPassword: true,
				canLinkGoogle: this.googleConfigured,
			},
		};
	}

	async listMyInvitations(userId: string) {
		const user = await this.requireUser(userId);
		return this.prisma.invitation.findMany({
			where: { email: user.email, status: 'pending' },
			include: {
				organization: {
					select: {
						id: true,
						name: true,
						slug: true,
						type: true,
						logo: true,
					},
				},
				inviter: { select: { id: true, name: true, email: true } },
			},
			orderBy: { expiresAt: 'asc' },
		});
	}

	async acceptMyInvitation(
		userId: string,
		invitationId: string,
		headers: Headers,
	) {
		await this.requireUser(userId);
		const result = await this.callAuth(() =>
			this.auth.api.acceptInvitation({ body: { invitationId }, headers }),
		);
		const acceptedOrgId = (result as { organizationId?: unknown } | null)
			?.organizationId;
		await this.record(
			'user.invitationAccepted',
			userId,
			invitationId,
			typeof acceptedOrgId === 'string'
				? { organizationId: acceptedOrgId }
				: undefined,
		);
		return result;
	}

	async rejectMyInvitation(
		userId: string,
		invitationId: string,
		headers: Headers,
	) {
		await this.requireUser(userId);
		const invitation = await this.prisma.invitation.findUnique({
			where: { id: invitationId },
			select: { organizationId: true },
		});
		const result = await this.callAuth(() =>
			this.auth.api.rejectInvitation({ body: { invitationId }, headers }),
		);
		await this.record(
			'user.invitationRejected',
			userId,
			invitationId,
			invitation?.organizationId
				? { organizationId: invitation.organizationId }
				: undefined,
		);
		return result;
	}

	async listMyOrganizations(
		userId: string,
		activeOrganizationId?: string | null,
	) {
		await this.requireUser(userId);
		const memberships = await this.prisma.member.findMany({
			where: { userId, organization: { deletedAt: null } },
			include: {
				organization: {
					select: {
						id: true,
						name: true,
						slug: true,
						type: true,
						logo: true,
					},
				},
			},
			orderBy: { createdAt: 'asc' },
		});
		const resolvedActiveOrganizationId =
			activeOrganizationId == null
				? (memberships[0]?.organizationId ?? null)
				: memberships.some(
							(m) => m.organizationId === activeOrganizationId,
					  )
					? activeOrganizationId
					: null;
		return memberships.map((m) => ({
			organization: m.organization,
			role: m.role,
			joinedAt: m.createdAt,
			isActive: m.organization.id === resolvedActiveOrganizationId,
		}));
	}

	async setActiveOrganization(
		userId: string,
		organizationId: string | null,
		headers: Headers,
	) {
		await this.requireUser(userId);
		if (organizationId) {
			const member = await this.prisma.member.findFirst({
				where: { userId, organizationId },
			});
			if (!member)
				throw new ForbiddenException(
					'Não pertences a esta organização',
				);
		}
		const result = await this.callAuth(() =>
			this.auth.api.setActiveOrganization({
				body: { organizationId },
				headers,
			}),
		);
		await this.record('user.activeOrganizationChanged', userId, userId, {
			organizationId,
		});
		return result;
	}

	async leaveOrganization(
		userId: string,
		organizationId: string,
		sessionCreatedAt: Date | string,
		currentPassword: string | undefined,
		headers: Headers,
	) {
		await this.requireStepUp(userId, sessionCreatedAt, currentPassword);
		const member = await this.prisma.member.findFirst({
			where: { userId, organizationId },
			include: { organization: true },
		});
		if (!member)
			throw new NotFoundException('Não pertences a esta organização');
		if (member.role === 'owner') {
			const owners = await this.prisma.member.count({
				where: { organizationId, role: 'owner' },
			});
			if (owners <= 1) {
				throw new ConflictException(
					'O owner único não pode sair da organização sem transferir ownership',
				);
			}
		}
		const result = await this.callAuth(() =>
			this.auth.api.leaveOrganization({
				body: { organizationId },
				headers,
			}),
		);
		await this.record('user.organizationLeft', userId, organizationId, {
			organizationId,
			role: member.role,
		});
		return result;
	}

	async updateMe(userId: string, input: UpdateMeInput) {
		await this.requireUser(userId);
		const updated = await this.prisma.user.update({
			where: { id: userId },
			data: { name: input.name },
		});
		await this.record('user.profileUpdated', userId, userId, {
			fields: Object.keys(input),
		});
		return this.presentUser(updated);
	}

	async changeEmail(
		userId: string,
		newEmail: string,
		callbackURL: string | undefined,
		headers: Headers,
		sessionCreatedAt: Date | string,
		currentPassword?: string,
	) {
		await this.requireStepUp(userId, sessionCreatedAt, currentPassword);
		const user = await this.requireUser(userId);
		const result = await this.callAuth(() =>
			this.auth.api.changeEmail({
				body: { newEmail, callbackURL },
				headers,
			}),
		);
		await this.record('user.emailChangeRequested', userId, userId, {
			from: user.email,
			to: newEmail,
		});
		await this.notify(
			user.email,
			'TaxiMidia — mudança de email pedida',
			'Foi pedida a mudança do email da tua conta TaxiMidia. Se não foste tu, contacta o suporte.',
			`email-change:${userId}:${newEmail}:${Date.now()}`,
			userId,
		);
		return result;
	}

	async sendVerificationEmail(
		userId: string,
		callbackURL: string | undefined,
		headers: Headers,
	) {
		const user = await this.requireUser(userId);
		return this.callAuth(() =>
			this.auth.api.sendVerificationEmail({
				body: { email: user.email, callbackURL },
				headers,
			}),
		);
	}

	/**
	 * Mudança de senha com a lógica do Better Auth replicada localmente
	 * (verify/hash + revogação transaccional) para não depender de cookies
	 * de resposta numa chamada server-side à API do Better Auth.
	 */
	async changePassword(
		userId: string,
		input: ChangePasswordInput,
		currentSessionId: string,
	) {
		await this.requireUser(userId);
		const account = await this.prisma.account.findFirst({
			where: { userId, providerId: 'credential' },
		});
		if (!account?.password) {
			throw new BadRequestException(
				'Conta sem senha definida; usa Set Password ou inicia sessão com Google',
			);
		}
		const valid = await verifyPassword({
			hash: account.password,
			password: input.currentPassword,
		});
		if (!valid) {
			throw new BadRequestException('Senha actual incorrecta');
		}
		const password = await hashPassword(input.newPassword);

		await this.prisma.$transaction(async (tx) => {
			await tx.account.update({
				where: { id: account.id },
				data: { password },
			});
			if (input.revokeOtherSessions) {
				await tx.session.deleteMany({
					where: { userId, id: { not: currentSessionId } },
				});
			}
		});

		const user = await this.requireUser(userId);
		await this.record('user.passwordChanged', userId, userId, {
			revokeOtherSessions: input.revokeOtherSessions,
		});
		await this.notify(
			user.email,
			'TaxiMidia — senha alterada',
			'A tua senha TaxiMidia foi alterada. Se não foste tu, redefine-a de imediato.',
			`pwd-changed:${userId}:${Date.now()}`,
			userId,
		);
		return { status: true };
	}

	async setPassword(
		userId: string,
		newPassword: string,
		headers: Headers,
		sessionCreatedAt: Date | string,
		currentPassword?: string,
	) {
		await this.requireStepUp(userId, sessionCreatedAt, currentPassword);
		await this.requireUser(userId);
		const account = await this.prisma.account.findFirst({
			where: { userId, providerId: 'credential' },
		});
		if (account?.password) {
			throw new ConflictException(
				'Já tens uma senha definida; usa a mudança de senha',
			);
		}
		const result = await this.callAuth(() =>
			this.auth.api.setPassword({ body: { newPassword }, headers }),
		);
		const user = await this.requireUser(userId);
		await this.record('user.passwordSet', userId, userId);
		await this.notify(
			user.email,
			'TaxiMidia — senha definida',
			'Uma senha foi definida na tua conta TaxiMidia.',
			`pwd-set:${userId}:${Date.now()}`,
			userId,
		);
		return result;
	}

	async listMyAccounts(userId: string) {
		await this.requireUser(userId);
		return this.prisma.account.findMany({
			where: { userId },
			select: {
				id: true,
				providerId: true,
				createdAt: true,
				updatedAt: true,
			},
			orderBy: { createdAt: 'asc' },
		});
	}

	async linkAccount(
		userId: string,
		input: LinkAccountInput,
		headers: Headers,
		sessionCreatedAt: Date | string,
		currentPassword?: string,
	) {
		await this.requireStepUp(userId, sessionCreatedAt, currentPassword);
		if (!this.googleConfigured) {
			throw new ServiceUnavailableException(
				'Google não configurado (GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET)',
			);
		}
		await this.requireUser(userId);
		const result = (await this.callAuth(() =>
			this.auth.api.linkSocialAccount({
				body: {
					provider: input.provider,
					callbackURL: input.callbackURL,
				},
				headers,
			}),
		)) as { url?: string; redirect?: boolean };
		if (!result.url) {
			throw new ServiceUnavailableException(
				'Não foi possível iniciar a vinculação do Google',
			);
		}
		await this.record('user.accountLinkRequested', userId, userId, {
			provider: input.provider,
		});
		return { provider: input.provider, url: result.url };
	}

	async unlinkAccount(
		userId: string,
		accountId: string,
		headers: Headers,
		sessionCreatedAt: Date | string,
		currentPassword?: string,
	) {
		await this.requireStepUp(userId, sessionCreatedAt, currentPassword);
		const account = await this.prisma.account.findFirst({
			where: { id: accountId, userId },
		});
		if (!account) throw new NotFoundException('Conta não encontrada');
		const count = await this.prisma.account.count({ where: { userId } });
		if (count <= 1) {
			throw new BadRequestException(
				'Não podes desvincular a única conta de acesso',
			);
		}
		await this.callAuth(() =>
			this.auth.api.unlinkAccount({ body: { accountId }, headers }),
		);
		const user = await this.requireUser(userId);
		await this.record('user.accountUnlinked', userId, userId, {
			provider: account.providerId,
		});
		await this.notify(
			user.email,
			'TaxiMidia — conta desvinculada',
			`A conta ${account.providerId} foi desvinculada da tua conta TaxiMidia.`,
			`unlinked:${account.id}:${Date.now()}`,
			userId,
		);
		return { status: true };
	}

	async deleteMyAccount(
		userId: string,
		currentPassword: string | undefined,
		sessionCreatedAt: Date | string,
	) {
		await this.requireStepUp(userId, sessionCreatedAt, currentPassword);
		const user = await this.requireUser(userId);
		const account = await this.prisma.account.findFirst({
			where: { userId, providerId: 'credential' },
		});
		if (account?.password) {
			if (!currentPassword) {
				throw new BadRequestException(
					'Senha actual obrigatória para apagar a conta',
				);
			}
			const valid = await verifyPassword({
				hash: account.password,
				password: currentPassword,
			});
			if (!valid) {
				throw new BadRequestException('Senha actual incorrecta');
			}
		}
		await this.softDeleteCore(userId, user, { source: 'self' });
		return { status: true };
	}

	// ---------------------------------------------------------------- sessões

	private presentSession(
		session: {
			id: string;
			createdAt: Date;
			updatedAt: Date;
			expiresAt: Date;
			ipAddress: string | null;
			userAgent: string | null;
			activeOrganizationId: string | null;
		},
		currentSessionId?: string,
	) {
		const current = currentSessionId
			? session.id === currentSessionId
			: false;
		return {
			id: session.id,
			createdAt: session.createdAt,
			updatedAt: session.updatedAt,
			expiresAt: session.expiresAt,
			ipAddress: session.ipAddress,
			userAgent: session.userAgent,
			device: parseUserAgent(session.userAgent),
			activeOrganizationId: session.activeOrganizationId,
			current,
			isCurrent: current,
		};
	}

	async listMySessions(userId: string, currentSessionId?: string) {
		await this.requireUser(userId);
		const sessions = await this.prisma.session.findMany({
			where: {
				userId,
				expiresAt: { gt: new Date() },
			},
			orderBy: { updatedAt: 'desc' },
		});
		return sessions.map((session) =>
			this.presentSession(session, currentSessionId),
		);
	}

	async revokeMySession(
		userId: string,
		sessionId: string,
		currentSessionId?: string,
	) {
		const session = await this.prisma.session.findFirst({
			where: { id: sessionId, userId },
		});
		if (!session) throw new NotFoundException('Sessão não encontrada');
		await this.prisma.session.delete({ where: { id: sessionId } });
		await this.record('user.sessionRevoked', userId, userId, {
			sessionId,
			current: sessionId === currentSessionId,
		});
		return { status: true };
	}

	async revokeMyOtherSessions(
		userId: string,
		currentSessionId: string,
		sessionCreatedAt: Date | string,
		currentPassword?: string,
	) {
		await this.requireStepUp(userId, sessionCreatedAt, currentPassword);
		const result = await this.prisma.session.deleteMany({
			where: { userId, id: { not: currentSessionId } },
		});
		await this.record('user.otherSessionsRevoked', userId, userId, {
			count: result.count,
		});
		return { revoked: result.count };
	}

	// ------------------------------------------------------------------ avatar

	private assertAvatarR2(): void {
		if (!this.r2.isConfigured || !this.r2.publicUrl('avatar-probe')) {
			throw new ServiceUnavailableException(
				'Avatar requer R2 configurado com URL pública (R2_PUBLIC_BASE_URL)',
			);
		}
	}

	async createAvatarUpload(userId: string, input: CreateAvatarUploadInput) {
		this.assertAvatarR2();
		await this.requireUser(userId);
		const extension = AVATAR_EXTENSION[input.mimeType] ?? 'jpg';
		const key = `avatars/${userId}/${generateUuidV7()}.${extension}`;
		const presigned = await this.r2.createPresignedPut(key, input.mimeType);
		return {
			avatarKey: key,
			uploadUrl: presigned.url,
			expiresIn: presigned.expiresIn,
		};
	}

	async confirmAvatar(userId: string, input: ConfirmAvatarInput) {
		this.assertAvatarR2();
		const user = await this.requireUser(userId);
		const prefix = `avatars/${userId}/`;
		if (!input.key.startsWith(prefix) || input.key.includes('..')) {
			throw new BadRequestException(
				'Chave de avatar inválida para este utilizador',
			);
		}

		const head = await this.r2.headObject('raw', input.key);
		if (!head) {
			throw new BadRequestException('Ficheiro ainda não está no R2');
		}
		if (head.contentLength > AVATAR_MAX_BYTES) {
			throw new BadRequestException('Avatar excede o limite de 5 MB');
		}
		const contentType = head.contentType
			?.split(';')[0]
			?.trim()
			.toLowerCase();
		if (!contentType || !(contentType in AVATAR_EXTENSION)) {
			throw new BadRequestException(
				'Avatar tem de ser JPEG, PNG ou WebP',
			);
		}

		const workDir = await mkdtemp(join(tmpdir(), 'taximidia-avatar-'));
		let readyKey: string;
		try {
			const inputPath = join(workDir, 'source');
			await this.r2.downloadToFile(
				'raw',
				input.key,
				inputPath,
				AVATAR_MAX_BYTES,
			);
			// .rotate() antes do crop/resize: aplica a orientação EXIF
			// (igual ao MediaTranscoder), senão fotos rodadas saem torcidas.
			let pipeline = sharp(inputPath, { failOn: 'error' }).rotate();
			if (input.crop) {
				pipeline = pipeline.extract({
					left: Math.round(input.crop.x),
					top: Math.round(input.crop.y),
					width: Math.round(input.crop.width),
					height: Math.round(input.crop.height),
				});
			}
			const processed = await pipeline
				.resize(512, 512, { fit: 'cover' })
				.jpeg({ quality: 85, mozjpeg: true })
				.toBuffer();
			readyKey = `avatars/${userId}/${generateUuidV7()}.jpg`;
			await this.r2.putObject('ready', readyKey, processed, 'image/jpeg');
		} finally {
			await rm(workDir, { recursive: true, force: true });
		}

		const updated = await this.prisma.user.update({
			where: { id: userId },
			data: { avatarKey: readyKey, image: this.r2.publicUrl(readyKey) },
		});
		// Best-effort: raw temporário e avatar anterior.
		await this.r2.deleteObjects('raw', [input.key]).catch(() => undefined);
		if (user.avatarKey && user.avatarKey !== readyKey) {
			await this.r2
				.deleteObjects('ready', [user.avatarKey])
				.catch(() => undefined);
		}
		await this.record('user.avatarUpdated', userId, userId, {
			avatarKey: readyKey,
		});
		return this.presentUser(updated);
	}

	async deleteAvatar(userId: string) {
		this.assertAvatarR2();
		const user = await this.requireUser(userId);
		if (user.avatarKey) {
			await this.r2
				.deleteObjects('ready', [user.avatarKey])
				.catch(() => undefined);
		}
		const updated = await this.prisma.user.update({
			where: { id: userId },
			data: { avatarKey: null, image: null },
		});
		await this.record('user.avatarDeleted', userId, userId, {
			hadAvatarKey: Boolean(user.avatarKey),
		});
		return this.presentUser(updated);
	}

	// -------------------------------------------------------------------- admin

	async listUsersAdmin(query: ListAdminUsersQuery) {
		const andConditions: Prisma.UserWhereInput[] = [];
		if (query.search) {
			const or: Prisma.UserWhereInput[] = [
				{
					name: {
						contains: query.search,
						mode: 'insensitive' as const,
					},
				},
				{
					email: {
						contains: query.search,
						mode: 'insensitive' as const,
					},
				},
			];
			if (/^[0-9a-f-]{36}$/i.test(query.search)) {
				or.push({ id: query.search });
			}
			andConditions.push({ OR: or });
		}
		if (query.banned === 'false') {
			andConditions.push({ OR: [{ banned: false }, { banned: null }] });
		}
		if (query.emailVerified === 'true')
			andConditions.push({ emailVerified: true });
		if (query.emailVerified === 'false')
			andConditions.push({ emailVerified: false });
		if (query.createdFrom || query.createdTo) {
			andConditions.push({
				createdAt: {
					...(query.createdFrom ? { gte: query.createdFrom } : {}),
					...(query.createdTo ? { lte: query.createdTo } : {}),
				},
			});
		}
		if (query.provider) {
			andConditions.push({
				accounts: { some: { providerId: query.provider } },
			});
		}
		if (query.hasActiveSession === 'true') {
			andConditions.push({
				sessions: { some: { expiresAt: { gt: new Date() } } },
			});
		}
		if (query.hasActiveSession === 'false') {
			andConditions.push({
				sessions: { none: { expiresAt: { gt: new Date() } } },
			});
		}
		const where: Prisma.UserWhereInput = {
			deletedAt:
				query.deleted === 'true' ? { not: null } : { equals: null },
			...(query.role ? { role: query.role } : {}),
			...(query.banned === 'true' ? { banned: true } : {}),
			...(andConditions.length > 0 ? { AND: andConditions } : {}),
		};

		const skip = (query.page - 1) * query.pageSize;
		const [total, users] = await this.prisma.$transaction([
			this.prisma.user.count({ where }),
			this.prisma.user.findMany({
				where,
				include: {
					_count: {
						select: {
							sessions: true,
							accounts: true,
							members: true,
						},
					},
				},
				orderBy: { [query.sortBy]: query.sortOrder },
				skip,
				take: query.pageSize,
			}),
		]);

		return {
			items: users.map((user) => this.presentUser(user)),
			total,
			page: query.page,
			pageSize: query.pageSize,
			totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
		};
	}

	async getUserAdmin(id: string) {
		const user = await this.requireUser(id, { includeDeleted: true });
		const [memberships, accounts, invitations, auditLogs, counts] =
			await Promise.all([
				this.prisma.member.findMany({
					where: { userId: id },
					include: {
						organization: {
							select: {
								id: true,
								name: true,
								slug: true,
								type: true,
							},
						},
					},
					orderBy: { createdAt: 'asc' },
				}),
				this.prisma.account.findMany({
					where: { userId: id },
					select: {
						id: true,
						providerId: true,
						createdAt: true,
						updatedAt: true,
					},
					orderBy: { createdAt: 'asc' },
				}),
				this.prisma.invitation.findMany({
					where: { inviterId: id },
					select: {
						id: true,
						email: true,
						role: true,
						status: true,
						expiresAt: true,
						organizationId: true,
					},
					orderBy: { createdAt: 'desc' },
					take: 20,
				}),
				this.prisma.auditLog.findMany({
					where: {
						OR: [
							{ actorUserId: id },
							{ targetType: 'User', targetId: id },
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
				this.prisma.$transaction([
					this.prisma.creative.count({ where: { createdById: id } }),
					this.prisma.campaign.count({ where: { createdById: id } }),
					this.prisma.session.count({
						where: { userId: id, expiresAt: { gt: new Date() } },
					}),
				]),
			]);

		return {
			...this.presentUser(user),
			organizations: memberships.map((member) => ({
				organization: member.organization,
				role: member.role,
				joinedAt: member.createdAt,
			})),
			accounts,
			invitations,
			recentAuditLogs: auditLogs,
			counts: {
				creatives: counts[0],
				campaigns: counts[1],
				activeSessions: counts[2],
			},
		};
	}

	async createUserAdmin(
		actorUserId: string,
		input: CreateAdminUserInput,
		headers: Headers,
	) {
		const existing = await this.prisma.user.findUnique({
			where: { email: input.email },
			select: { id: true },
		});
		if (existing) {
			throw new ConflictException('Email já registado');
		}
		const result = (await this.callAuth(() =>
			this.auth.api.createUser({
				body: {
					email: input.email,
					name: input.name,
					...(input.password ? { password: input.password } : {}),
					role: input.role,
				},
				headers,
			}),
		)) as { id?: string; user?: { id: string } };
		const createdId = result.user?.id ?? result.id;
		if (!createdId) {
			throw new ServiceUnavailableException('Utilizador criado sem id');
		}
		await this.record('user.createdByAdmin', actorUserId, createdId, {
			role: input.role,
			passwordDefined: Boolean(input.password),
		});
		return this.getUserAdmin(createdId);
	}

	async updateUserAdmin(
		actorUserId: string,
		id: string,
		input: UpdateAdminUserInput,
		headers: Headers,
	) {
		const user = await this.requireUser(id);
		if (Object.keys(input).length > 0) {
			await this.callAuth(() =>
				this.auth.api.adminUpdateUser({
					body: {
						userId: id,
						data: {
							...(input.name !== undefined
								? { name: input.name }
								: {}),
							...(input.image !== undefined
								? { image: input.image }
								: {}),
						},
					},
					headers,
				}),
			);
		}
		// Se a imagem foi redefinida manualmente, a chave R2 deixa de valer.
		if (
			input.image !== undefined &&
			user.avatarKey &&
			input.image !== this.r2.publicUrl(user.avatarKey)
		) {
			const oldKey = user.avatarKey;
			await this.prisma.user.update({
				where: { id },
				data: { avatarKey: null },
			});
			await this.r2
				.deleteObjects('ready', [oldKey])
				.catch(() => undefined);
		}
		await this.record('user.updatedByAdmin', actorUserId, id, {
			fields: Object.keys(input),
		});
		return this.getUserAdmin(id);
	}

	async changeUserEmailAdmin(
		actorUserId: string,
		id: string,
		newEmail: string,
	) {
		const user = await this.requireUser(id);
		if (user.email === newEmail) {
			throw new BadRequestException('O novo email é igual ao actual');
		}
		const existing = await this.prisma.user.findUnique({
			where: { email: newEmail },
			select: { id: true },
		});
		if (existing) throw new ConflictException('Email já registado');

		await this.prisma.$transaction(async (tx) => {
			await tx.user.update({
				where: { id },
				data: { email: newEmail, emailVerified: false },
			});
			await tx.session.deleteMany({ where: { userId: id } });
		});
		await this.record('user.emailChangedByAdmin', actorUserId, id, {
			from: user.email,
			to: newEmail,
		});
		await this.notify(
			user.email,
			'TaxiMidia — email alterado por um administrador',
			'O email da tua conta TaxiMidia foi alterado por um administrador. Se não reconheceste esta acção, contacta o suporte.',
			`admin-email-old:${id}:${newEmail}:${Date.now()}`,
			id,
		);
		await this.notify(
			newEmail,
			'TaxiMidia — confirma o teu novo email',
			'O email da tua conta TaxiMidia foi alterado. Inicia sessão e confirma este endereço.',
			`admin-email-new:${id}:${newEmail}:${Date.now()}`,
			id,
		);
		return this.getUserAdmin(id);
	}

	async setUserRoleAdmin(
		actorUserId: string,
		id: string,
		role: 'ADMIN' | 'MODERATOR' | 'FLEET_MANAGER' | 'FINANCE' | 'USER',
		headers: Headers,
	) {
		const target = await this.requireUser(id);
		if (actorUserId === id) {
			throw new BadRequestException(
				'Não podes alterar o teu próprio papel',
			);
		}
		if (target.role === 'ADMIN' && role !== 'ADMIN') {
			const admins = await this.prisma.user.count({
				where: { role: 'ADMIN', deletedAt: null },
			});
			if (admins <= 1) {
				throw new ConflictException(
					'É necessário manter pelo menos um ADMIN',
				);
			}
		}
		await this.callAuth(() =>
			this.auth.api.setRole({ body: { userId: id, role }, headers }),
		);
		await this.record('user.roleChanged', actorUserId, id, {
			from: target.role,
			to: role,
		});
		await this.notify(
			target.email,
			'TaxiMidia — papel alterado',
			`O teu papel na plataforma TaxiMidia foi alterado para ${role}.`,
			`role:${id}:${role}:${Date.now()}`,
			id,
		);
		return this.getUserAdmin(id);
	}

	async banUserAdmin(
		actorUserId: string,
		id: string,
		reason: string | undefined,
		expiresInSeconds: number | undefined,
		headers: Headers,
	) {
		if (actorUserId === id) {
			throw new BadRequestException(
				'Não podes bloquear a tua própria conta',
			);
		}
		const target = await this.requireUser(id);
		await this.callAuth(() =>
			this.auth.api.banUser({
				body: {
					userId: id,
					banReason: reason,
					banExpiresIn: expiresInSeconds,
				},
				headers,
			}),
		);
		await this.record('user.banned', actorUserId, id, {
			reason,
			expiresInSeconds,
		});
		await this.notify(
			target.email,
			'TaxiMidia — conta bloqueada',
			'A tua conta TaxiMidia foi bloqueada por um administrador.',
			`ban:${id}:${Date.now()}`,
			id,
		);
		return this.getUserAdmin(id);
	}

	async unbanUserAdmin(actorUserId: string, id: string, headers: Headers) {
		await this.requireUser(id);
		await this.callAuth(() =>
			this.auth.api.unbanUser({ body: { userId: id }, headers }),
		);
		await this.record('user.unbanned', actorUserId, id);
		return this.getUserAdmin(id);
	}

	async setUserPasswordAdmin(
		actorUserId: string,
		id: string,
		newPassword: string,
		headers: Headers,
	) {
		const target = await this.requireUser(id);
		await this.callAuth(() =>
			this.auth.api.setUserPassword({
				body: { userId: id, newPassword },
				headers,
			}),
		);
		await this.prisma.session.deleteMany({ where: { userId: id } });
		await this.record('user.passwordSetByAdmin', actorUserId, id);
		await this.notify(
			target.email,
			'TaxiMidia — senha redefinida por um administrador',
			'A tua senha TaxiMidia foi redefinida por um administrador e todas as sessões foram terminadas.',
			`admin-pwd:${id}:${Date.now()}`,
			id,
		);
		return { status: true };
	}

	async listUserSessionsAdmin(id: string) {
		await this.requireUser(id, { includeDeleted: true });
		const sessions = await this.prisma.session.findMany({
			where: { userId: id, expiresAt: { gt: new Date() } },
			orderBy: { updatedAt: 'desc' },
		});
		return sessions.map((session) => this.presentSession(session));
	}

	async revokeUserSessionAdmin(
		actorUserId: string,
		id: string,
		sessionId: string,
	) {
		const session = await this.prisma.session.findFirst({
			where: { id: sessionId, userId: id },
		});
		if (!session) throw new NotFoundException('Sessão não encontrada');
		await this.prisma.session.delete({ where: { id: sessionId } });
		await this.record('user.sessionRevokedByAdmin', actorUserId, id, {
			sessionId,
		});
		return { status: true };
	}

	async revokeAllUserSessionsAdmin(actorUserId: string, id: string) {
		await this.requireUser(id, { includeDeleted: true });
		const result = await this.prisma.session.deleteMany({
			where: { userId: id },
		});
		await this.record('user.sessionsRevokedByAdmin', actorUserId, id, {
			count: result.count,
		});
		return { revoked: result.count };
	}

	private async softDeleteCore(
		actorUserId: string,
		user: NonNullable<UserRow>,
		metadata: Record<string, unknown>,
	) {
		const previousEmail = user.email;
		await this.prisma.$transaction(async (tx) => {
			await tx.session.deleteMany({ where: { userId: user.id } });
			await tx.user.update({
				where: { id: user.id },
				data: {
					deletedAt: new Date(),
					banned: true,
					banReason: 'soft-deleted',
					email: `${user.email}:deleted:${user.id}`,
				},
			});
		});
		await this.record('user.softDeleted', actorUserId, user.id, {
			...metadata,
			previousEmail,
			previousRole: user.role,
		});
		await this.notify(
			previousEmail,
			'TaxiMidia — conta apagada',
			'A tua conta TaxiMidia foi apagada. Contacta o suporte se quiseres restaurá-la.',
			`soft-deleted:${user.id}:${Date.now()}`,
			user.id,
		);
	}

	async softDeleteUserAdmin(actorUserId: string, id: string) {
		if (actorUserId === id) {
			throw new BadRequestException(
				'Usa a eliminação da conta própria para a tua conta',
			);
		}
		const target = await this.requireUser(id);
		if (target.role === 'ADMIN') {
			const admins = await this.prisma.user.count({
				where: { role: 'ADMIN', deletedAt: null },
			});
			if (admins <= 1) {
				throw new ConflictException(
					'É necessário manter pelo menos um ADMIN',
				);
			}
		}
		await this.softDeleteCore(actorUserId, target, { source: 'admin' });
		return { status: true };
	}

	async restoreUserAdmin(actorUserId: string, id: string) {
		const target = await this.requireUser(id, { includeDeleted: true });
		if (!target.deletedAt) {
			throw new BadRequestException('Utilizador não está apagado');
		}
		const audit = await this.prisma.auditLog.findFirst({
			where: {
				targetType: 'User',
				targetId: id,
				action: 'user.softDeleted',
			},
			orderBy: { createdAt: 'desc' },
			select: { metadata: true },
		});
		const metadata = (audit?.metadata ?? {}) as { previousEmail?: unknown };
		const suffix = `:deleted:${id}`;
		const restoredEmail =
			typeof metadata.previousEmail === 'string'
				? metadata.previousEmail
				: target.email.endsWith(suffix)
					? target.email.slice(0, -suffix.length)
					: null;
		if (!restoredEmail) {
			throw new ConflictException(
				'Email original não pôde ser recuperado do registo de auditoria',
			);
		}
		const existing = await this.prisma.user.findUnique({
			where: { email: restoredEmail },
			select: { id: true },
		});
		if (existing && existing.id !== id) {
			throw new ConflictException('Email original já está registado');
		}
		const restored = await this.prisma.user.update({
			where: { id },
			data: {
				email: restoredEmail,
				deletedAt: null,
				banned: false,
				banReason: null,
			},
		});
		await this.record('user.restored', actorUserId, id, {
			email: restoredEmail,
		});
		return this.presentUser(restored);
	}
}
