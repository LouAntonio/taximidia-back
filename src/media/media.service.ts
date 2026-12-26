import {
	BadRequestException,
	Injectable,
	NotFoundException,
	ServiceUnavailableException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { generateUuidV7 } from '../common/ids.js';
import { withPrismaErrors } from '../common/prisma-errors.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QUEUES } from '../queues/queues.constants.js';
import { QueuesService } from '../queues/queues.service.js';
import {
	MAX_UPLOAD_BYTES,
	MEDIA_HEIGHT,
	MEDIA_WIDTH,
	type CreateUploadInput,
} from './media.schemas.js';
import { R2StorageService } from './r2.storage.js';

const EXTENSION_BY_MIME: Record<string, string> = {
	'image/jpeg': 'jpg',
	'image/png': 'png',
	'image/webp': 'webp',
	'video/mp4': 'mp4',
	'video/quicktime': 'mov',
};

const STAFF_ROLES = new Set(['ADMIN', 'MODERATOR', 'FLEET_MANAGER', 'FINANCE']);

export interface MediaJobData {
	creativeId: string;
	correlationId: string;
}

@Injectable()
export class MediaService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly r2: R2StorageService,
		private readonly queues: QueuesService,
		private readonly audit: AuditService,
	) {}

	private assertR2(): void {
		if (!this.r2.isConfigured) {
			throw new ServiceUnavailableException(
				'Cloudflare R2 não configurado',
			);
		}
	}

	private present<
		T extends { storageKey: string; readyStorageKey?: string | null },
	>(creative: T): T & { url: string | null } {
		return {
			...creative,
			url: this.r2.publicUrl(
				creative.readyStorageKey ?? creative.storageKey,
			),
		};
	}

	/** Passo 1: emitir Presigned PUT para o React enviar o ficheiro directamente ao R2. */
	async createUpload(
		input: CreateUploadInput,
		actorUserId: string,
		organizationId: string | undefined,
	) {
		this.assertR2();
		if (!organizationId) {
			throw new BadRequestException('Organização activa é obrigatória');
		}
		const creativeId = generateUuidV7();
		const extension = EXTENSION_BY_MIME[input.mimeType] ?? 'bin';
		const rawKey = `raw-uploads/${organizationId}/${creativeId}.${extension}`;
		const type = input.mimeType.startsWith('video/') ? 'VIDEO' : 'IMAGE';

		const creative = await withPrismaErrors(() =>
			this.prisma.creative.create({
				data: {
					id: creativeId,
					organizationId,
					name: input.filename,
					type,
					mimeType: input.mimeType,
					storageKey: rawKey,
					rawStorageKey: rawKey,
					width: MEDIA_WIDTH,
					height: MEDIA_HEIGHT,
					durationSeconds: 0,
					fileSizeBytes: input.fileSizeBytes,
					processingStatus: 'UPLOADING',
					status: 'DRAFT',
					cropConfigJson: input.cropConfig as never,
					createdById: actorUserId,
				},
			}),
		);

		const presigned = await this.r2.createPresignedPut(
			rawKey,
			input.mimeType,
		);
		return {
			creativeId: creative.id,
			uploadUrl: presigned.url,
			rawStorageKey: rawKey,
			expiresIn: presigned.expiresIn,
		};
	}

	/** Passo 2: confirmar o objecto no R2 e enfileirar a transcodificação. */
	async completeUpload(creativeId: string, actorUserId: string) {
		this.assertR2();
		const creative = await this.prisma.creative.findFirst({
			where: { id: creativeId, deletedAt: null },
		});
		if (!creative) throw new NotFoundException('Criativo não encontrado');
		if (creative.processingStatus !== 'UPLOADING') {
			throw new BadRequestException(
				'O upload já foi confirmado ou está em processamento',
			);
		}
		if (!creative.rawStorageKey) {
			throw new BadRequestException('Criativo sem rawStorageKey');
		}

		const head = await this.r2.headObject('raw', creative.rawStorageKey);
		if (!head) {
			throw new BadRequestException('Ficheiro ainda não está no R2');
		}
		if (head.contentLength > MAX_UPLOAD_BYTES) {
			throw new BadRequestException('Ficheiro excede o limite de 100 MB');
		}

		const updated = await this.prisma.creative.update({
			where: { id: creativeId },
			data: {
				processingStatus: 'PROCESSING',
				fileSizeBytes: head.contentLength,
				processingError: null,
			},
		});
		await this.enqueueTranscode(creativeId, actorUserId);
		return this.present(updated);
	}

	async retryProcessing(creativeId: string, actorUserId: string) {
		const creative = await this.prisma.creative.findFirst({
			where: { id: creativeId, deletedAt: null },
		});
		if (!creative) throw new NotFoundException('Criativo não encontrado');
		if (creative.processingStatus === 'READY') {
			throw new BadRequestException('Criativo já está pronto');
		}
		if (!creative.rawStorageKey) {
			throw new BadRequestException('Criativo sem ficheiro de origem');
		}
		const updated = await this.prisma.creative.update({
			where: { id: creativeId },
			data: { processingStatus: 'PROCESSING', processingError: null },
		});
		await this.enqueueTranscode(creativeId, actorUserId);
		return this.present(updated);
	}

	private async enqueueTranscode(
		creativeId: string,
		actorUserId: string,
	): Promise<void> {
		const correlationId = generateUuidV7();
		await this.queues.enqueue<MediaJobData>(
			QUEUES.MEDIA_TRANSCODE,
			'transcode',
			{ creativeId, correlationId },
		);
		await this.audit.record({
			actorUserId,
			action: 'creative.transcodeQueued',
			targetType: 'Creative',
			targetId: creativeId,
			metadata: { correlationId },
		});
	}

	async findAll(role: string, organizationId?: string | null) {
		const orgIds = STAFF_ROLES.has(role)
			? undefined
			: organizationId
				? [organizationId]
				: [];
		const creatives = await this.prisma.creative.findMany({
			where: {
				deletedAt: null,
				...(orgIds ? { organizationId: { in: orgIds } } : {}),
			},
			orderBy: { createdAt: 'desc' },
		});
		return creatives.map((creative) => this.present(creative));
	}

	async findOne(id: string) {
		const creative = await this.prisma.creative.findFirst({
			where: { id, deletedAt: null },
		});
		if (!creative) throw new NotFoundException('Criativo não encontrado');
		return this.present(creative);
	}

	async softDelete(id: string, actorUserId: string): Promise<void> {
		const creative = await this.findOne(id);
		await withPrismaErrors(async () => {
			await this.prisma.creative.update({
				where: { id },
				data: {
					deletedAt: new Date(),
					storageKey: `${creative.storageKey}:deleted:${id}`,
					rawStorageKey: creative.rawStorageKey
						? `${creative.rawStorageKey}:deleted:${id}`
						: null,
					readyStorageKey: creative.readyStorageKey
						? `${creative.readyStorageKey}:deleted:${id}`
						: null,
				},
			});
		});
		if (this.r2.isConfigured) {
			const readyKeys: string[] = [];
			if (creative.readyStorageKey) {
				const shared = await this.prisma.creative.count({
					where: {
						readyStorageKey: creative.readyStorageKey,
						deletedAt: null,
					},
				});
				if (shared === 0) readyKeys.push(creative.readyStorageKey);
			}
			if (creative.thumbnailKey) {
				const shared = await this.prisma.creative.count({
					where: {
						thumbnailKey: creative.thumbnailKey,
						deletedAt: null,
					},
				});
				if (shared === 0) readyKeys.push(creative.thumbnailKey);
			}
			await this.r2.deleteObjects('ready', readyKeys);
			const rawKey = creative.rawStorageKey ?? creative.storageKey;
			if (rawKey.startsWith('raw-uploads/')) {
				await this.r2.deleteObjects('raw', [rawKey]);
			}
		}
		await this.audit.record({
			actorUserId,
			organizationId: creative.organizationId,
			action: 'creative.softDelete',
			targetType: 'Creative',
			targetId: id,
			metadata: { releasedStorageKey: creative.storageKey },
		});
	}
}
