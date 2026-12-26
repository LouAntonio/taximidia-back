import { z } from 'zod';

export const organizationTypeSchema = z.enum(['ADVERTISER', 'FLEET_PARTNER']);
export const memberRoleSchema = z.enum([
	'owner',
	'admin',
	'campaign_manager',
	'billing_manager',
	'fleet_supervisor',
	'viewer',
]);

const passwordStepUpSchema = z.string().max(128).optional();

export const orgIdParamSchema = z.object({ id: z.uuid() });
export const orgMemberParamSchema = z.object({
	id: z.uuid(),
	memberId: z.uuid(),
});
export const orgInvitationParamSchema = z.object({
	id: z.uuid(),
	invitationId: z.string().min(1).max(128),
});

export const updateOrganizationSchema = z.object({
	name: z.string().trim().min(2).max(120).optional(),
	slug: z
		.string()
		.trim()
		.min(2)
		.max(80)
		.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
		.optional(),
	logo: z.url().nullable().optional(),
	billingEmail: z.email().optional().nullable(),
	phone: z.string().trim().max(40).optional().nullable(),
	taxId: z.string().trim().max(60).optional().nullable(),
	address: z.string().trim().max(255).optional().nullable(),
	city: z.string().trim().max(120).optional().nullable(),
	country: z.string().trim().length(2).optional().nullable(),
	currentPassword: passwordStepUpSchema,
});

const advertiserProfileSchema = z.object({
	companyName: z.string().trim().min(2).max(160).optional(),
	billingContactName: z.string().trim().max(120).optional().nullable(),
	billingContactEmail: z.email().optional().nullable(),
	notes: z.string().trim().max(1000).optional().nullable(),
});

const fleetProfileSchema = z.object({
	operatorName: z.string().trim().min(2).max(160).optional(),
	fleetContactName: z.string().trim().max(120).optional().nullable(),
	fleetContactEmail: z.email().optional().nullable(),
	payoutPhone: z.string().trim().max(40).optional().nullable(),
	vehicleCountEstimate: z.coerce
		.number()
		.int()
		.min(0)
		.max(100000)
		.optional()
		.nullable(),
	notes: z.string().trim().max(1000).optional().nullable(),
});

export const ORG_LOGO_MAX_BYTES = 5 * 1024 * 1024;
export const orgLogoUploadMimeTypes = [
	'image/jpeg',
	'image/png',
	'image/webp',
] as const;

export const createOrgLogoUploadSchema = z.object({
	filename: z.string().trim().min(1).max(255),
	mimeType: z.enum(orgLogoUploadMimeTypes),
	fileSizeBytes: z.number().int().positive().max(ORG_LOGO_MAX_BYTES),
});

export const confirmOrgLogoSchema = z.object({
	key: z.string().trim().min(1).max(512),
	currentPassword: passwordStepUpSchema,
});

export const deleteOrgLogoSchema = z.object({
	currentPassword: passwordStepUpSchema,
});

export const upsertOrganizationProfileSchema = z.object({
	billingEmail: z.email().optional().nullable(),
	phone: z.string().trim().max(40).optional().nullable(),
	taxId: z.string().trim().max(60).optional().nullable(),
	address: z.string().trim().max(255).optional().nullable(),
	city: z.string().trim().max(120).optional().nullable(),
	country: z.string().trim().length(2).optional().nullable(),
	advertiserProfile: advertiserProfileSchema.optional(),
	fleetProfile: fleetProfileSchema.optional(),
	markOnboardingComplete: z.boolean().optional(),
	currentPassword: passwordStepUpSchema,
});

export const inviteMemberSchema = z.object({
	email: z.email().transform((v) => v.trim().toLowerCase()),
	role: memberRoleSchema,
});

export const updateMemberRoleSchema = z.object({
	role: memberRoleSchema,
	currentPassword: passwordStepUpSchema,
});

export const transferOwnershipSchema = z.object({
	newOwnerMemberId: z.uuid(),
	currentPassword: passwordStepUpSchema,
});

export const removeMemberSchema = z.object({
	currentPassword: passwordStepUpSchema,
});

export const listOrganizationsAdminQuerySchema = z.object({
	page: z.coerce.number().int().positive().default(1),
	pageSize: z.coerce.number().int().positive().max(100).default(20),
	search: z.string().trim().min(1).max(120).optional(),
	type: organizationTypeSchema.optional(),
	status: z.enum(['active', 'suspended', 'deleted']).optional(),
	sortBy: z.enum(['createdAt', 'name', 'slug']).default('createdAt'),
	sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const suspendOrganizationSchema = z.object({
	reason: z.string().trim().min(1).max(500).optional(),
});

export const adminUpdateOrganizationSchema = z.object({
	name: z.string().trim().min(2).max(120).optional(),
	slug: z
		.string()
		.trim()
		.min(2)
		.max(80)
		.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
		.optional(),
	billingEmail: z.email().optional().nullable(),
	phone: z.string().trim().max(40).optional().nullable(),
	taxId: z.string().trim().max(60).optional().nullable(),
	address: z.string().trim().max(255).optional().nullable(),
	city: z.string().trim().max(120).optional().nullable(),
	country: z.string().trim().length(2).optional().nullable(),
});

export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
export type UpsertOrganizationProfileInput = z.infer<
	typeof upsertOrganizationProfileSchema
>;
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;
export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;
export type TransferOwnershipInput = z.infer<typeof transferOwnershipSchema>;
export type ListOrganizationsAdminQuery = z.infer<
	typeof listOrganizationsAdminQuerySchema
>;
export type AdminUpdateOrganizationInput = z.infer<
	typeof adminUpdateOrganizationSchema
>;

export const upsertAdvertiserBillingProfileSchema = z.object({
	legalName: z.string().trim().min(2).max(160),
	taxId: z.string().trim().min(4).max(60),
	billingEmail: z.email(),
	phone: z.string().trim().max(40).optional().nullable(),
	address: z.string().trim().min(3).max(255),
	city: z.string().trim().min(2).max(120),
	country: z.string().trim().length(2).default('AO'),
	poNumber: z.string().trim().max(80).optional().nullable(),
	invoiceNotes: z.string().trim().max(1000).optional().nullable(),
	currentPassword: passwordStepUpSchema,
});

export const upsertFleetPayoutProfileSchema = z.object({
	legalName: z.string().trim().min(2).max(160),
	taxId: z.string().trim().min(4).max(60),
	contactEmail: z.email().optional().nullable(),
	phone: z.string().trim().max(40).optional().nullable(),
	address: z.string().trim().max(255).optional().nullable(),
	city: z.string().trim().max(120).optional().nullable(),
	country: z.string().trim().length(2).default('AO'),
	payoutMethod: z
		.enum(['BANK', 'MULTICAIXA', 'MOBILE_MONEY'])
		.default('BANK'),
	payoutBeneficiaryName: z.string().trim().min(2).max(160),
	payoutAccountNumber: z.string().trim().min(3).max(80),
	payoutBankName: z.string().trim().max(120).optional().nullable(),
	payoutNotes: z.string().trim().max(1000).optional().nullable(),
	currentPassword: passwordStepUpSchema,
});

export type UpsertAdvertiserBillingProfileInput = z.infer<
	typeof upsertAdvertiserBillingProfileSchema
>;
export type UpsertFleetPayoutProfileInput = z.infer<
	typeof upsertFleetPayoutProfileSchema
>;
