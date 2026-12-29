import { z } from 'zod';

export const MEDIA_WIDTH = 240;
export const MEDIA_HEIGHT = 80;
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

export const uploadMimeTypes = [
	'image/jpeg',
	'image/png',
	'image/webp',
	'video/mp4',
	'video/quicktime',
] as const;

export const createUploadSchema = z.object({
	filename: z.string().trim().min(1).max(255),
	mimeType: z.enum(uploadMimeTypes),
	fileSizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES),
	cropConfig: z
		.object({
			x: z.number().nonnegative(),
			y: z.number().nonnegative(),
			width: z.number().positive(),
			height: z.number().positive(),
		})
		.optional(),
});

export const uuidParamSchema = z.object({ id: z.uuid() });

export const deleteManyCreativesSchema = z.object({
	ids: z.array(z.uuid()).min(1).max(100),
});

export type CreateUploadInput = z.infer<typeof createUploadSchema>;

export const creativeStatusSchema = z.enum([
	'DRAFT',
	'PENDING_REVIEW',
	'APPROVED',
	'REJECTED',
	'ARCHIVED',
]);

export const creativeProcessingStatusSchema = z.enum([
	'UPLOADING',
	'PROCESSING',
	'READY',
	'FAILED',
]);

export const listCreativesQuerySchema = z.object({
	page: z.coerce.number().int().positive().default(1),
	pageSize: z.coerce.number().int().positive().max(100).default(50),
	status: creativeStatusSchema.optional(),
	processingStatus: creativeProcessingStatusSchema.optional(),
	organizationId: z.uuid().optional(),
	search: z.string().trim().min(1).max(120).optional(),
});

export type ListCreativesQuery = z.infer<typeof listCreativesQuerySchema>;

export const reviewCreativeSchema = z
	.object({
		decision: z.enum(['APPROVED', 'REJECTED']),
		reason: z.string().trim().min(1).max(500).optional(),
	})
	.refine((value) => value.decision === 'APPROVED' || Boolean(value.reason), {
		path: ['reason'],
		message: 'O motivo é obrigatório ao rejeitar',
	});

export type ReviewCreativeInput = z.infer<typeof reviewCreativeSchema>;
