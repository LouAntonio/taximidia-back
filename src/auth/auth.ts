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
import { renderBrandedEmail } from '../notifications/email-template.js';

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
	const siteUrl =
		config.get('PUBLIC_SITE_URL', { infer: true }) ??
		config.get('BETTER_AUTH_URL', { infer: true });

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
					'Confirme a sua conta TáxiMídia',
					`Confirme o seu email para activar a conta TáxiMídia: ${url}`,
					renderBrandedEmail({
						siteUrl,
						title: 'Confirme a sua conta',
						preheader:
							'Confirme o seu email para activar a conta TáxiMídia.',
						intro: 'Recebemos um pedido para activar a sua conta TáxiMídia.',
						contentHtml:
							'<p style="margin:0;">Clique no botão abaixo para confirmar o seu email e concluir o acesso.</p>',
						ctaLabel: 'Confirmar email',
						ctaUrl: url,
						footerNote:
							'Se não criou esta conta, pode ignorar este email.',
					}),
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
					'Redefina a sua senha TáxiMídia',
					`Redefina a sua senha TáxiMídia: ${url}`,
					renderBrandedEmail({
						siteUrl,
						title: 'Redefinir senha',
						preheader:
							'Pedido para redefinir a sua senha TáxiMídia.',
						intro: 'Recebemos um pedido para redefinir a senha da sua conta.',
						contentHtml:
							'<p style="margin:0;">Clique no botão abaixo para escolher uma nova senha. Se não fez este pedido, pode ignorar este email.</p>',
						ctaLabel: 'Redefinir senha',
						ctaUrl: url,
						footerNote:
							'Por segurança, este link expira após algum tempo.',
					}),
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
					'A sua senha TáxiMídia foi alterada',
					'A sua senha TáxiMídia foi alterada através de um pedido de redefinição.',
					renderBrandedEmail({
						siteUrl,
						title: 'Senha alterada',
						preheader: 'A sua senha TáxiMídia foi alterada.',
						contentHtml:
							'<p style="margin:0 0 12px;">A senha da sua conta TáxiMídia foi alterada com sucesso.</p><p style="margin:0;">Se não foi você, contacte o suporte de imediato.</p>',
						footerNote: 'Este é um aviso automático de segurança.',
					}),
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
				async sendInvitationEmail(data) {
					const inviteUrl = `${siteUrl}/app/convites?convite=${encodeURIComponent(data.id)}`;
					const subject = `Convite para ${data.organization.name} na TáxiMídia`;
					const text = `Foi convidado para a organização ${data.organization.name} na TáxiMídia. Aceite o convite aqui: ${inviteUrl}`;
					const html = renderBrandedEmail({
						siteUrl,
						title: 'Convite para organização',
						preheader: `Convite para ${data.organization.name} na TáxiMídia.`,
						intro: `${data.inviter.user.name || data.inviter.user.email} convidou-o para a organização ${data.organization.name}.`,
						contentHtml:
							'<p style="margin:0;">Clique no botão abaixo para ver e aceitar o convite na plataforma.</p>',
						ctaLabel: 'Ver convite',
						ctaUrl: inviteUrl,
						footerNote:
							'Se não esperava este convite, pode ignorar este email.',
					});
					if (notifications) {
						const jobId = createHash('sha256')
							.update(`invite:${data.id}:${data.email}`)
							.digest('hex')
							.slice(0, 24);
						await notifications.enqueueEmail(
							{ to: data.email, subject, text, html },
							`org-invite-${jobId}`,
						);
						return;
					}
					console.warn(
						`[org-invite] Notificações não ligadas; convite para ${data.email}: ${inviteUrl}`,
					);
				},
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
					afterCreateOrganization: async ({ organization, user }) => {
						await audit
							?.record({
								actorUserId: user.id,
								organizationId: organization.id,
								action: 'org.created',
								targetType: 'Organization',
								targetId: organization.id,
								metadata: { type: organization.type },
							})
							.catch(() => undefined);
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
					const subject = 'O seu link de acesso TáxiMídia';
					const text = `Use este link para entrar na TáxiMídia: ${url}`;
					const html = renderBrandedEmail({
						siteUrl,
						title: 'Entrar na TáxiMídia',
						preheader: 'Use este link seguro para iniciar sessão.',
						intro: 'Recebemos um pedido de acesso à sua conta.',
						contentHtml:
							'<p style="margin:0;">Clique no botão abaixo para entrar na plataforma. Este link é pessoal e de uso único.</p>',
						ctaLabel: 'Entrar na plataforma',
						ctaUrl: url,
						footerNote:
							'Se não pediu este link, pode ignorar este email.',
					});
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
