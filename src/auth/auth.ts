import { betterAuth, APIError } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { admin, bearer, magicLink, organization } from 'better-auth/plugins';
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
import { sendMagicLinkEmail } from './magic-link-sender.js';
import { generateUuidV7 } from '../common/ids.js';

export function createAuth(
	prisma: PrismaClient,
	config: ConfigService<Env, true>,
) {
	const googleClientId = config.get('GOOGLE_CLIENT_ID', { infer: true });
	const googleClientSecret = config.get('GOOGLE_CLIENT_SECRET', {
		infer: true,
	});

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
		emailAndPassword: { enabled: true },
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
		},
		user: {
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
					await sendMagicLinkEmail(
						{
							smtpHost: config.get('SMTP_HOST', { infer: true }),
							smtpPort: config.get('SMTP_PORT', { infer: true }),
							smtpUser: config.get('SMTP_USER', { infer: true }),
							smtpPassword: config.get('SMTP_PASSWORD', {
								infer: true,
							}),
							mailFrom: config.get('MAIL_FROM', { infer: true }),
						},
						{ email, url },
					);
				},
			}),
		],
	});
}

export type Auth = ReturnType<typeof createAuth>;
