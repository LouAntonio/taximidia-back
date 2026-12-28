import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { AuditService } from '../audit/audit.service.js';
import { requestIdStorage } from '../common/request-context.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QUEUES } from '../queues/queues.constants.js';
import { MAX_UPLOAD_BYTES } from './media.schemas.js';
import { MediaTranscoder } from './media-transcoder.js';
import type { MediaJobData } from './media.service.js';
import { R2StorageService } from './r2.storage.js';

const EXTENSION_BY_MIME: Record<string, string> = {
	'image/jpeg': 'jpg',
	'image/png': 'png',
	'image/webp': 'webp',
	'video/mp4': 'mp4',
	'video/quicktime': 'mov',
};

/** Worker BullMQ: baixa o bruto do R2, converte 240×80, deduplica por MD5 e publica em ready-media. */
@Injectable()
@Processor(QUEUES.MEDIA_TRANSCODE, { concurrency: 2 })
export class MediaTranscodeProcessor extends WorkerHost {
	private readonly logger = new Logger(MediaTranscodeProcessor.name);

	constructor(
		private readonly prisma: PrismaService,
		private readonly r2: R2StorageService,
		private readonly transcoder: MediaTranscoder,
		private readonly audit: AuditService,
	) {
		super();
	}

	async process(job: Job<MediaJobData>): Promise<void> {
		// Restaura o X-Request-Id do request que enfileirou o job, para que
		// logs e AuditService.record() dentro do worker o registem.
		const requestId = job.data.requestId ?? job.data.correlationId;
		if (requestId) {
			await requestIdStorage.run(requestId, () =>
				this.processJob(job),
			);
			return;
		}
		await this.processJob(job);
	}

	private async processJob(job: Job<MediaJobData>): Promise<void> {
		const { creativeId, correlationId } = job.data;
		const creative = await this.prisma.creative.findUnique({
			where: { id: creativeId },
		});
		if (!creative || creative.deletedAt || !creative.rawStorageKey) return;
		if (creative.processingStatus === 'READY') return;

		const workDir = await mkdtemp(join(tmpdir(), 'taximidia-media-'));
		try {
			// Touch: reinicia o relógio do stale-check do cleanup.
			await this.prisma.creative.update({
				where: { id: creativeId },
				data: { processingStatus: 'PROCESSING', processingError: null },
			});

			const head = await this.r2.headObject(
				'raw',
				creative.rawStorageKey,
			);
			if (!head) throw new Error('Objecto raw não encontrado no R2');
			if (head.contentLength > MAX_UPLOAD_BYTES) {
				throw new Error(
					`Ficheiro excede o limite de ${MAX_UPLOAD_BYTES} bytes`,
				);
			}
			const actualType = head.contentType
				?.split(';')[0]
				?.trim()
				.toLowerCase();
			if (actualType && actualType !== creative.mimeType.toLowerCase()) {
				throw new Error(
					`Content-Type no R2 (${actualType}) difere do declarado (${creative.mimeType})`,
				);
			}

			const extension = EXTENSION_BY_MIME[creative.mimeType] ?? 'mp4';
			const inputPath = join(workDir, `source.${extension}`);
			const outputPath = join(
				workDir,
				creative.mimeType.startsWith('video/')
					? 'ready.mp4'
					: 'ready.jpg',
			);
			await this.r2.downloadToFile(
				'raw',
				creative.rawStorageKey,
				inputPath,
				MAX_UPLOAD_BYTES,
			);

			const result = await this.transcoder.transcode(
				inputPath,
				creative.mimeType,
				creative.cropConfigJson,
				outputPath,
			);
			// MD5 do ficheiro pronto (o que o Gateway Huidu irá cachear nos táxis).
			const fileMd5 = createHash('md5')
				.update(result.output)
				.digest('hex');

			const cached = await this.prisma.creative.findFirst({
				where: {
					id: { not: creativeId },
					fileMd5,
					processingStatus: 'READY',
					deletedAt: null,
					readyStorageKey: { not: null },
				},
				select: { readyStorageKey: true, thumbnailKey: true },
			});

			let readyKey: string;
			let thumbnailKey: string | null;
			if (cached?.readyStorageKey) {
				readyKey = cached.readyStorageKey;
				thumbnailKey = cached.thumbnailKey ?? null;
			} else {
				const ext = result.mimeType === 'video/mp4' ? 'mp4' : 'jpg';
				readyKey = `ready-media/${creative.organizationId}/${creativeId}.${ext}`;
				thumbnailKey = `ready-media/${creative.organizationId}/${creativeId}-thumb.jpg`;
				await this.r2.putObject(
					'ready',
					readyKey,
					result.output,
					result.mimeType,
				);
				await this.r2.putObject(
					'ready',
					thumbnailKey,
					result.thumbnail,
					'image/jpeg',
				);
			}

			await this.prisma.creative.update({
				where: { id: creativeId },
				data: {
					readyStorageKey: readyKey,
					thumbnailKey,
					fileMd5,
					fileSizeBytes: result.output.length,
					width: result.width,
					height: result.height,
					durationSeconds: result.durationSeconds,
					processingStatus: 'READY',
					processingError: null,
					confirmedAt: new Date(),
					status: 'PENDING_REVIEW',
				},
			});
			await this.audit.record({
				actorUserId: creative.createdById,
				organizationId: creative.organizationId,
				action: 'creative.transcoded',
				targetType: 'Creative',
				targetId: creativeId,
				metadata: {
					correlationId,
					fileMd5,
					fileSizeBytes: result.output.length,
					deduplicated: Boolean(cached?.readyStorageKey),
				},
			});
		} catch (error) {
			const message =
				error instanceof Error ? error.message : String(error);
			const maxAttempts = job.opts.attempts ?? 3;
			const attempt = job.attemptsMade + 1;
			const isFinalAttempt = attempt >= maxAttempts;
			this.logger.warn(
				`Transcode ${creativeId} tentativa ${attempt}/${maxAttempts} falhou: ${message}`,
			);
			await this.prisma.creative
				.update({
					where: { id: creativeId },
					data: {
						processingStatus: isFinalAttempt
							? 'FAILED'
							: 'PROCESSING',
						processingError: message.slice(0, 1000),
					},
				})
				.catch(() => undefined);
			await this.audit
				.record({
					organizationId: creative.organizationId,
					action: isFinalAttempt
						? 'creative.transcodeFailed'
						: 'creative.transcodeRetryScheduled',
					targetType: 'Creative',
					targetId: creativeId,
					metadata: {
						correlationId,
						attempt,
						maxAttempts,
						error: message.slice(0, 500),
					},
				})
				.catch(() => undefined);
			throw error;
		} finally {
			await rm(workDir, { recursive: true, force: true });
		}
	}
}
