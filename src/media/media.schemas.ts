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
