import { betterAuth, APIError } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import {
	admin,
	bearer,
	magicLink,
	oneTap,
	organization,
} from 'better-auth/plugins';
import type { ConfigService } from '@nestjs/config';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { Env } from '../config/env.validation.js';
import {
	globalAc,
	globalRoles,
	organizationAc,
	organizationRoles,
	staffGlobalRoles,
	isMemberRoleAllowedForOrganizationType,
} from './access-control/index.js';
import { createHash } from 'node:crypto';
import type { AuditService } from '../audit/audit.service.js';
import { generateUuidV7 } from '../common/ids.js';
import type { NotificationsService } from '../notifications/notifications.service.js';

export function createAuth(
	prisma: PrismaClient,
	config: ConfigService<Env, true>,
	notifications?: Pick<NotificationsService, 'enqueueEmail'>,
	audit?: Pick<AuditService, 'record'>,
) {
	const googleClientId = config.get('GOOGLE_CLIENT_ID', { infer: true });
	const googleClientSecret = config.get('GOOGLE_CLIENT_SECRET', {
		infer: true,
	});

	// E-mails de auth via fila Resend (mesmo padrão do magic link); sem
	// notificações (CLI) ficam apenas registados no log.
	const sendAuthEmail = async (
		to: string,
		subject: string,
		text: string,
		html: string,
		seed: string,
	) => {
		if (!notifications) {
			console.warn(
				`[auth-email] Notificações não ligadas; para ${to}: ${text}`,
			);
			return;
		}
		const jobId = createHash('sha256')
			.update(seed)
			.digest('hex')
			.slice(0, 24);
		await notifications.enqueueEmail(
			{ to, subject, text, html },
			`auth-email-${jobId}`,
		);
	};

	return betterAuth({
		database: prismaAdapter(prisma, { provider: 'postgresql' }),
		secret: config.get('BETTER_AUTH_SECRET', { infer: true }),
		baseURL: config.get('BETTER_AUTH_URL', { infer: true }),
		trustedOrigins:
			config
				.get('TRUSTED_ORIGINS', { infer: true })
				?.split(',')
				.map((origin) => origin.trim())
				.filter(Boolean) ?? [],
		// Verificação obrigatória para contas email/password (Google fica fora:
		// o provedor já atesta o email). sendOnSignIn reenvia para quem
		// ainda não verificou.
		emailVerification: {
			sendOnSignIn: true,
			sendVerificationEmail: async ({ user, url }) => {
				await sendAuthEmail(
					user.email,
					'TaxiMidia — confirma a tua conta',
					`Confirma o teu email: ${url}`,
					`<p>Confirma o teu email para activar a conta TaxiMidia:</p><p><a href="${url}">Confirmar email</a></p>`,
					`verify:${url}`,
				);
			},
		},
		emailAndPassword: {
			enabled: true,
			requireEmailVerification: true,
			minPasswordLength: 8,
			maxPasswordLength: 128,
			// Garante revogação mesmo quando o reset não passa pelo hook custom.
			revokeSessionsOnPasswordReset: true,
			sendResetPassword: async ({ user, url }) => {
				await sendAuthEmail(
					user.email,
					'TaxiMidia — redefine a tua senha',
					`Redefine a tua senha: ${url}`,
					`<p>Redefine a tua senha TaxiMidia:</p><p><a href="${url}">Redefinir senha</a></p>`,
					`reset:${url}`,
				);
			},
			onPasswordReset: async ({ user }) => {
				await audit
					?.record({
						actorUserId: user.id,
						action: 'user.passwordResetCompleted',
						targetType: 'User',
						targetId: user.id,
					})
					.catch(() => undefined);
				await sendAuthEmail(
					user.email,
					'TaxiMidia — senha alterada',
					'A tua senha TaxiMidia foi alterada através de um reset.',
					'<p>A tua senha TaxiMidia foi alterada.</p><p>Se não foste tu, contacta o suporte de imediato.</p>',
					`reset-done:${user.id}:${Date.now()}`,
				);
			},
		},
		account: {
			// Link explícito do Google (ou match de email verificado); sem
			// trustedProviders, não há link forçado pelo provedor.
			accountLinking: { enabled: true },
		},
		socialProviders:
			googleClientId && googleClientSecret
				? {
						google: {
							clientId: googleClientId,
							clientSecret: googleClientSecret,
						},
					}
				: undefined,
		advanced: {
			// Todos os IDs gerados pelo Better Auth são UUIDv7 (mesmo tipo das colunas @db.Uuid).
			database: {
				generateId: () => generateUuidV7(),
			},
		},
		session: {
			cookieCache: { enabled: false },
			// 7 dias de validade, renovada a cada 24h; freshAge curto para step-up.
			expiresIn: 60 * 60 * 24 * 7,
			updateAge: 60 * 60 * 24,
			freshAge: 60 * 15,
		},
		user: {
			// Mudança de email com confirmação para o novo endereço.
			changeEmail: { enabled: true },
			additionalFields: {
				role: {
					type: [
						'ADMIN',
						'MODERATOR',
						'FLEET_MANAGER',
						'FINANCE',
						'USER',
					],
					required: true,
					defaultValue: 'USER',
					input: false,
				},
				deletedAt: {
					type: 'date',
					required: false,
					input: false,
					returned: false,
				},
				avatarKey: {
					type: 'string',
					required: false,
					input: false,
					returned: false,
				},
			},
		},
		databaseHooks: {
			user: {
				create: {
					before: async (user) => ({
						data: { ...user, role: 'USER' as const },
					}),
				},
			},
			session: {
				// Utilizadores soft-deleted não podem abrir nova sessão (nem fazer login).
				create: {
					before: async (session) => {
						const user = await prisma.user.findUnique({
							where: { id: session.userId },
							select: { deletedAt: true },
						});
						if (user?.deletedAt) {
							return false;
						}
						return { data: session };
					},
				},
			},
		},
		plugins: [
			bearer({ requireSignature: true }),
			...(googleClientId ? [oneTap()] : []),
			admin({
				ac: globalAc,
				roles: globalRoles,
				defaultRole: 'USER',
				adminRoles: [...staffGlobalRoles],
			}),
			organization({
				ac: organizationAc,
				roles: organizationRoles,
				allowUserToCreateOrganization: async (user) =>
					user.role === 'USER' || user.role === 'ADMIN',
				schema: {
					organization: {
						additionalFields: {
							type: {
								type: ['ADVERTISER', 'FLEET_PARTNER'],
								required: true,
								input: true,
								defaultValue: 'ADVERTISER',
							},
						},
					},
				},
				organizationHooks: {
					beforeCreateOrganization: async ({ organization }) => {
						if (
							organization.type !== 'ADVERTISER' &&
							organization.type !== 'FLEET_PARTNER'
						) {
							throw new APIError('BAD_REQUEST', {
								message: 'Invalid organization type',
							});
						}
					},
					beforeAddMember: async ({ member, organization }) => {
						if (
							!isMemberRoleAllowedForOrganizationType(
								String(organization.type),
								String(member.role),
							)
						) {
							throw new APIError('BAD_REQUEST', {
								message: `Role ${member.role} is not allowed for organization type ${organization.type}`,
							});
						}
					},
					beforeUpdateMemberRole: async ({
						newRole,
						organization,
					}) => {
						if (
							!isMemberRoleAllowedForOrganizationType(
								String(organization.type),
								String(newRole),
							)
						) {
							throw new APIError('BAD_REQUEST', {
								message: `Role ${newRole} is not allowed for organization type ${organization.type}`,
							});
						}
					},
				},
			}),
			magicLink({
				sendMagicLink: async ({ email, url }) => {
					const subject = 'TaxiMidia — início de sessão';
					const text = `Clique para iniciar sessão: ${url}`;
					const html = `<p>Clique para iniciar sessão na plataforma TaxiMidia:</p><p><a href="${url}">Entrar</a></p>`;
					if (notifications) {
						const jobId = createHash('sha256')
							.update(`${email}:${url}`)
							.digest('hex')
							.slice(0, 24);
						await notifications.enqueueEmail(
							{ to: email, subject, text, html },
							`magic-link-${jobId}`,
						);
						return;
					}
					console.warn(
						`[magic-link] Notificações não ligadas (CLI); link para ${email}: ${url}`,
					);
				},
			}),
		],
	});
}

export type Auth = ReturnType<typeof createAuth>;
