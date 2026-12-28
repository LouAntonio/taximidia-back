import { z } from 'zod';

export const globalRoleSchema = z.enum([
	'ADMIN',
	'MODERATOR',
	'FLEET_MANAGER',
	'FINANCE',
	'USER',
]);

const passwordSchema = z
	.string()
	.min(8, 'A senha deve ter pelo menos 8 caracteres')
	.max(128, 'A senha deve ter no máximo 128 caracteres')
	.refine((value) => /[A-Za-z]/.test(value), {
		message: 'A senha deve conter pelo menos uma letra',
	})
	.refine((value) => /\d/.test(value), {
		message: 'A senha deve conter pelo menos um número',
	});
const emailSchema = z.email().transform((value) => value.trim().toLowerCase());

export const updateMeSchema = z.object({
	name: z.string().trim().min(1).max(120).optional(),
});

export const changeEmailSchema = z.object({
	newEmail: emailSchema,
	callbackURL: z.string().trim().max(512).optional(),
	// Step-up: senha actual (ou sessão fresh).
	currentPassword: z.string().max(128).optional(),
});

export const changePasswordSchema = z.object({
	currentPassword: z.string().min(1).max(128),
	newPassword: passwordSchema,
	revokeOtherSessions: z.boolean().default(true),
});

export const setPasswordSchema = z.object({
	newPassword: passwordSchema,
	// Step-up para contas OAuth-only (sessão fresh) ou confirmação explícita.
	currentPassword: z.string().max(128).optional(),
});

export const sendVerificationEmailSchema = z.object({
	callbackURL: z.string().trim().max(512).optional(),
});

export const linkAccountSchema = z.object({
	provider: z.literal('google').default('google'),
	callbackURL: z.string().trim().max(512).optional(),
	currentPassword: z.string().max(128).optional(),
});

export const unlinkAccountSchema = z.object({
	accountId: z.uuid(),
	currentPassword: z.string().max(128).optional(),
});

export const revokeSessionSchema = z.object({
	sessionId: z.uuid(),
});

export const revokeOtherSessionsSchema = z.object({
	currentPassword: z.string().max(128).optional(),
});

export const deleteMyAccountSchema = z.object({
	currentPassword: z.string().max(128).optional(),
});

export const stepUpSchema = z.object({
	currentPassword: z.string().min(1).max(128),
});

export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

export const avatarUploadMimeTypes = [
	'image/jpeg',
	'image/png',
	'image/webp',
] as const;

export const createAvatarUploadSchema = z.object({
	filename: z.string().trim().min(1).max(255),
	mimeType: z.enum(avatarUploadMimeTypes),
	fileSizeBytes: z.number().int().positive().max(AVATAR_MAX_BYTES),
});

export const confirmAvatarSchema = z.object({
	key: z.string().trim().min(1).max(512),
	crop: z
		.object({
			x: z.number().nonnegative(),
			y: z.number().nonnegative(),
			width: z.number().positive(),
			height: z.number().positive(),
		})
		.optional(),
});

export const uuidParamSchema = z.object({ id: z.uuid() });

export const invitationIdParamSchema = z.object({
	id: z.string().min(1).max(128),
});

export const setActiveOrganizationSchema = z.object({
	organizationId: z.uuid().nullable(),
});

export const listAdminUsersQuerySchema = z.object({
	page: z.coerce.number().int().positive().default(1),
	pageSize: z.coerce.number().int().positive().max(100).default(20),
	search: z.string().trim().min(1).max(120).optional(),
	role: globalRoleSchema.optional(),
	banned: z.enum(['true', 'false']).optional(),
	deleted: z.enum(['true', 'false']).optional(),
	emailVerified: z.enum(['true', 'false']).optional(),
	provider: z.enum(['credential', 'google']).optional(),
	hasActiveSession: z.enum(['true', 'false']).optional(),
	// ISO datetime (representável em JSON Schema/Swagger); o output continua Date.
	createdFrom: z.iso
		.datetime()
		.transform((value) => new Date(value))
		.optional(),
	createdTo: z.iso
		.datetime()
		.transform((value) => new Date(value))
		.optional(),
	sortBy: z
		.enum(['createdAt', 'updatedAt', 'name', 'email'])
		.default('createdAt'),
	sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const createAdminUserSchema = z.object({
	email: emailSchema,
	name: z.string().trim().min(1).max(120),
	// Opcional: contas criadas pelo admin entram por magic link/Google e
	// definem a própria senha depois do primeiro acesso.
	password: passwordSchema.optional(),
	role: globalRoleSchema.default('USER'),
});

export const updateAdminUserSchema = z.object({
	name: z.string().trim().min(1).max(120).optional(),
	image: z.url().nullable().optional(),
});

export const changeAdminEmailSchema = z.object({
	newEmail: emailSchema,
});

export const setRoleSchema = z.object({
	role: globalRoleSchema,
});

export const banUserSchema = z.object({
	reason: z.string().trim().min(1).max(500).optional(),
	expiresInSeconds: z
		.number()
		.int()
		.positive()
		.max(365 * 24 * 3600)
		.optional(),
});

export const adminSetPasswordSchema = z.object({
	newPassword: passwordSchema,
});

export type UpdateMeInput = z.infer<typeof updateMeSchema>;
export type ChangeEmailInput = z.infer<typeof changeEmailSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type LinkAccountInput = z.infer<typeof linkAccountSchema>;
export type CreateAvatarUploadInput = z.infer<typeof createAvatarUploadSchema>;
export type ConfirmAvatarInput = z.infer<typeof confirmAvatarSchema>;
export type ListAdminUsersQuery = z.infer<typeof listAdminUsersQuerySchema>;
export type CreateAdminUserInput = z.infer<typeof createAdminUserSchema>;
export type UpdateAdminUserInput = z.infer<typeof updateAdminUserSchema>;
