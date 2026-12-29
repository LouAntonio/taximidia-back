import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
	Injectable,
	Logger,
	NotFoundException,
	ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditService } from '../audit/audit.service.js';
import { generateUuidV7 } from '../common/ids.js';
import { getRequestId } from '../common/request-context.js';
import { withPrismaErrors } from '../common/prisma-errors.js';
import type { Env } from '../config/env.validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QUEUES } from '../queues/queues.constants.js';
import { QueuesService } from '../queues/queues.service.js';
import {
	MAX_UPLOAD_BYTES,
	MEDIA_HEIGHT,
	MEDIA_WIDTH,
	type CreateUploadInput,
	type ListCreativesQuery,
	type ReviewCreativeInput,
} from './media.schemas.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { R2StorageService, type R2BucketKind } from './r2.storage.js';

const EXTENSION_BY_MIME: Record<string, string> = {
	'image/jpeg': 'jpg',
	'image/png': 'png',
	'image/webp': 'webp',
	'video/mp4': 'mp4',
	'video/quicktime': 'mov',
};

/**
 * Leitura global de criativos: apenas papéis com permissão `creative: read`
 * em `global.roles.ts` (ADMIN e MODERATOR).
 */
const CREATIVE_READ_ROLES = new Set(['ADMIN', 'MODERATOR']);
/**
 * Escrita cross-organização sobre criativos de terceiros: apenas ADMIN.
 * FLEET_MANAGER e FINANCE não têm permissões `creative` no nível global
 * (ver `src/auth/access-control/global.roles.ts`) e ficam bloqueados nas
 * mutações de media; os restantes papéis só escrevem na própria
 * organização ADVERTISER com papel de membro de escrita.
 */
const CREATIVE_WRITE_ROLES = new Set(['ADMIN']);
/** Aprovar/rejeitar criativos: papéis com `creative: review/reject` globais. */
const CREATIVE_REVIEW_ROLES = new Set(['ADMIN', 'MODERATOR']);
const MEDIA_BLOCKED_ROLES = new Set(['FLEET_MANAGER', 'FINANCE']);
const WRITE_ROLES = new Set(['owner', 'admin', 'campaign_manager']);

export interface MediaJobData {
	creativeId: string;
	correlationId: string;
	/** X-Request-Id do request originário, restaurado no worker via AsyncLocalStorage. */
	requestId?: string;
}

export interface MediaCleanupSummary {
	pendingDeleted: number;
	staleRequeued: number;
	failedRawDeleted: number;
	readyRawDeleted: number;
	orphanDeleted: number;
	purged: number;
	destroyFailures: number;
}

interface CreativeKeys {
	id: string;
	storageKey: string;
	rawStorageKey: string | null;
	readyStorageKey: string | null;
	thumbnailKey: string | null;
}

const HOUR_MS = 3600_000;
const DAY_MS = 24 * HOUR_MS;

@Injectable()
export class MediaService {
	private readonly logger = new Logger(MediaService.name);

	constructor(
		private readonly prisma: PrismaService,
		private readonly r2: R2StorageService,
		private readonly queues: QueuesService,
		private readonly audit: AuditService,
		private readonly config: ConfigService<Env, true>,
		private readonly settings: SettingsService,
		private readonly notifications: NotificationsService,
	) {}

	private assertR2(): void {
		if (!this.r2.isConfigured) {
			throw new ServiceUnavailableException(
				'Cloudflare R2 não configurado',
			);
		}
	}

	private assertAccess(
		creative: { organizationId: string },
		role: string,
		organizationId?: string | null,
	): void {
		if (CREATIVE_READ_ROLES.has(role)) return;
		if (!organizationId || creative.organizationId !== organizationId) {
			// 404 deliberado: UUIDv7 é temporal e não se confirma existência alheia.
			throw new NotFoundException('Criativo não encontrado');
		}
	}

	/**
	 * Mutações de media: apenas ADMIN escreve cross-organização;
	 * FLEET_MANAGER/FINANCE estão bloqueados (sem permissões `creative`
	 * globais); os restantes só na organização activa se esta for
	 * ADVERTISER e o membro tiver papel de escrita
	 * (owner/admin/campaign_manager).
	 */
	private async assertWriteAccess(
		actorUserId: string,
		role: string,
		organizationId?: string | null,
	): Promise<void> {
		if (CREATIVE_WRITE_ROLES.has(role)) return;
		if (MEDIA_BLOCKED_ROLES.has(role)) {
			throw new ForbiddenException('Sem permissão para gerir criativos');
		}
		if (!organizationId) {
			throw new ForbiddenException(
				'Organização activa é obrigatória para gerir criativos',
			);
		}
		const organization = await this.prisma.organization.findUnique({
			where: { id: organizationId },
			select: { type: true, deletedAt: true, suspendedAt: true },
		});
		if (
			organization &&
			!organization.deletedAt &&
			organization.suspendedAt
		) {
			throw new ForbiddenException('Organização suspensa');
		}
		if (
			!organization ||
			organization.deletedAt ||
			organization.type !== 'ADVERTISER'
		) {
			throw new ForbiddenException(
				'Apenas organizações anunciantes podem gerir criativos',
			);
		}
		const member = await this.prisma.member.findFirst({
			where: { userId: actorUserId, organizationId },
			select: { role: true },
		});
		if (!member || !WRITE_ROLES.has(member.role)) {
			throw new ForbiddenException(
				'Sem permissão para gerir criativos nesta organização',
			);
		}
	}

	private async findAccessible(
		id: string,
		role: string,
		organizationId?: string | null,
	) {
		const creative = await this.prisma.creative.findFirst({
			where: { id, deletedAt: null },
			include: {
				organization: { select: { name: true, type: true } },
			},
		});
		if (!creative) throw new NotFoundException('Criativo não encontrado');
		this.assertAccess(creative, role, organizationId);
		return creative;
	}

	private async present<
		T extends {
			storageKey: string;
			rawStorageKey?: string | null;
			readyStorageKey?: string | null;
		},
	>(creative: T): Promise<T & { url: string | null }> {
		let url: string | null = null;
		const readyKey =
			creative.readyStorageKey ??
			(creative.storageKey.startsWith('ready-media/')
				? creative.storageKey
				: null);
		if (readyKey) {
			url = this.r2.publicUrl(readyKey);
			if (!url && this.r2.isConfigured) {
				try {
					url = await this.r2.createPresignedGet('ready', readyKey);
				} catch {
					url = null;
				}
			}
		} else if (creative.rawStorageKey && this.r2.isConfigured) {
			try {
				url = await this.r2.createPresignedGet(
					'raw',
					creative.rawStorageKey,
				);
			} catch {
				url = null;
			}
		}
		return { ...creative, url };
	}

	/** Valida o objecto raw no R2; em falha marca o criativo FAILED e lança 400. */
	private async checkAndClaimRaw(creative: {
		id: string;
		mimeType: string;
		rawStorageKey: string | null;
	}): Promise<{ contentLength: number }> {
		if (!creative.rawStorageKey) {
			await this.markFailed(creative.id, 'Criativo sem rawStorageKey');
			throw new BadRequestException('Criativo sem rawStorageKey');
		}
		let head: Awaited<ReturnType<R2StorageService['headObject']>>;
		try {
			head = await this.r2.headObject('raw', creative.rawStorageKey);
		} catch (error) {
			const message =
				error instanceof Error ? error.message : String(error);
			await this.markFailed(creative.id, message.slice(0, 1000));
			throw error;
		}
		if (!head) {
			await this.markFailed(
				creative.id,
				'Ficheiro ainda não está no R2 (objecto não encontrado)',
			);
			throw new BadRequestException('Ficheiro ainda não está no R2');
		}
		if (head.contentLength > MAX_UPLOAD_BYTES) {
			await this.markFailed(
				creative.id,
				`Ficheiro excede o limite de ${MAX_UPLOAD_BYTES} bytes`,
			);
			throw new BadRequestException('Ficheiro excede o limite de 100 MB');
		}
		const actualType = head.contentType
			?.split(';')[0]
			?.trim()
			.toLowerCase();
		if (actualType && actualType !== creative.mimeType.toLowerCase()) {
			const message = `Content-Type no R2 (${actualType}) difere do declarado (${creative.mimeType})`;
			await this.markFailed(creative.id, message);
			throw new BadRequestException(message);
		}
		return head;
	}

	private async markFailed(id: string, message: string): Promise<void> {
		await this.prisma.creative
			.update({
				where: { id },
				data: { processingStatus: 'FAILED', processingError: message },
			})
			.catch(() => undefined);
	}

	/** Passo 1: registar UPLOADING na BD e emitir Presigned PUT para o R2. */
	async createUpload(
		input: CreateUploadInput,
		actorUserId: string,
		organizationId: string | undefined,
		role = 'USER',
	) {
		this.assertR2();
		if (!organizationId) {
			throw new BadRequestException('Organização activa é obrigatória');
		}
		await this.assertWriteAccess(actorUserId, role, organizationId);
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

		try {
			const presigned = await this.r2.createPresignedPut(
				rawKey,
				input.mimeType,
			);
			await this.audit
				.record({
					actorUserId,
					organizationId,
					action: 'creative.created',
					targetType: 'Creative',
					targetId: creativeId,
					metadata: { name: input.filename, type },
				})
				.catch(() => undefined);
			return {
				creativeId: creative.id,
				uploadUrl: presigned.url,
				rawStorageKey: rawKey,
				expiresIn: presigned.expiresIn,
			};
		} catch (error) {
			// Compensação: sem assinatura não pode existir linha órfã.
			await this.prisma.creative
				.delete({ where: { id: creativeId } })
				.catch(() => undefined);
			throw error;
		}
	}

	/** Passo 2 (idempotente): confirmar o objecto no R2 e enfileirar a transcodificação. */
	async completeUpload(
		creativeId: string,
		actorUserId: string,
		role: string,
		organizationId?: string | null,
	) {
		this.assertR2();
		await this.assertWriteAccess(actorUserId, role, organizationId);
		const creative = await this.findAccessible(
			creativeId,
			role,
			organizationId,
		);
		if (
			creative.processingStatus === 'PROCESSING' ||
			creative.processingStatus === 'READY'
		) {
			return this.present(creative);
		}
		if (creative.processingStatus === 'FAILED') {
			throw new ConflictException(
				'Transcodificação falhou anteriormente; usa o endpoint de retry',
			);
		}

		const head = await this.checkAndClaimRaw(creative);
		const claim = await this.prisma.creative.updateMany({
			where: {
				id: creativeId,
				processingStatus: 'UPLOADING',
				deletedAt: null,
			},
			data: {
				processingStatus: 'PROCESSING',
				fileSizeBytes: head.contentLength,
				processingError: null,
			},
		});
		const updated = await this.findAccessible(
			creativeId,
			role,
			organizationId,
		);
		if (claim.count === 0) {
			// Outra invocação concorrente já reclamou o upload.
			return this.present(updated);
		}
		await this.enqueueTranscode(creativeId, actorUserId);
		return this.present(updated);
	}

	async retryProcessing(
		creativeId: string,
		actorUserId: string,
		role: string,
		organizationId?: string | null,
	) {
		this.assertR2();
		await this.assertWriteAccess(actorUserId, role, organizationId);
		const creative = await this.findAccessible(
			creativeId,
			role,
			organizationId,
		);
		if (creative.processingStatus === 'READY') {
			throw new BadRequestException('Criativo já está pronto');
		}
		if (creative.processingStatus === 'PROCESSING') {
			return this.present(creative);
		}

		const head = await this.checkAndClaimRaw(creative);
		const claim = await this.prisma.creative.updateMany({
			where: {
				id: creativeId,
				processingStatus: { in: ['UPLOADING', 'FAILED'] },
				deletedAt: null,
			},
			data: {
				processingStatus: 'PROCESSING',
				fileSizeBytes: head.contentLength,
				processingError: null,
			},
		});
		const updated = await this.findAccessible(
			creativeId,
			role,
			organizationId,
		);
		if (claim.count === 0) {
			return this.present(updated);
		}
		await this.enqueueTranscode(
			creativeId,
			actorUserId,
			`transcode-${creativeId}-retry-${Date.now()}`,
		);
		return this.present(updated);
	}

	private async enqueueTranscode(
		creativeId: string,
		actorUserId: string | null,
		jobId = `transcode-${creativeId}`,
	): Promise<void> {
		const correlationId = getRequestId() ?? generateUuidV7();
		await this.queues.enqueue<MediaJobData>(
			QUEUES.MEDIA_TRANSCODE,
			'transcode',
			{ creativeId, correlationId, requestId: correlationId },
			{ jobId },
		);
		await this.audit.record({
			actorUserId,
			action: 'creative.transcodeQueued',
			targetType: 'Creative',
			targetId: creativeId,
			metadata: { correlationId },
		});
	}

	async findAll(
		role: string,
		organizationId?: string | null,
		query: ListCreativesQuery = { page: 1, pageSize: 50 },
	) {
		const orgIds = CREATIVE_READ_ROLES.has(role)
			? undefined
			: organizationId
				? [organizationId]
				: [];
		const baseWhere = {
			deletedAt: null,
			...(orgIds ? { organizationId: { in: orgIds } } : {}),
			...(query.organizationId && CREATIVE_READ_ROLES.has(role)
				? { organizationId: query.organizationId }
				: {}),
			...(query.search
				? {
						name: {
							contains: query.search,
							mode: 'insensitive' as const,
						},
					}
				: {}),
		};
		const where = {
			...baseWhere,
			...(query.status ? { status: query.status } : {}),
			...(query.processingStatus
				? { processingStatus: query.processingStatus }
				: {}),
		};
		const [creatives, total, groups] = await Promise.all([
			this.prisma.creative.findMany({
				where,
				include: {
					organization: { select: { name: true, type: true } },
				},
				orderBy: { createdAt: 'desc' },
				skip: (query.page - 1) * query.pageSize,
				take: query.pageSize,
			}),
			this.prisma.creative.count({ where }),
			this.prisma.creative.groupBy({
				by: ['status'],
				where: baseWhere,
				_count: { _all: true },
			}),
		]);
		const statusCounts: Record<string, number> = {};
		for (const group of groups) {
			statusCounts[group.status] = group._count._all;
		}
		return {
			items: await Promise.all(
				creatives.map(async (creative) => this.present(creative)),
			),
			total,
			page: query.page,
			pageSize: query.pageSize,
			totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
			statusCounts,
		};
	}

	async findOne(id: string, role: string, organizationId?: string | null) {
		const creative = await this.findAccessible(id, role, organizationId);
		return this.present(creative);
	}

	/** Submete um rascunho/rejeitado pronto para revisão de moderação. */
	async submitForReview(
		id: string,
		actorUserId: string,
		role: string,
		organizationId?: string | null,
	) {
		await this.assertWriteAccess(actorUserId, role, organizationId);
		const creative = await this.findAccessible(id, role, organizationId);
		if (creative.status !== 'DRAFT' && creative.status !== 'REJECTED') {
			throw new ConflictException(
				'Apenas criativos em rascunho ou rejeitados podem ser submetidos a revisão',
			);
		}
		if (creative.processingStatus !== 'READY') {
			throw new BadRequestException(
				'O criativo tem de estar processado antes de ser submetido a revisão',
			);
		}
		const updated = await this.prisma.creative.update({
			where: { id },
			data: {
				status: 'PENDING_REVIEW',
				rejectionReason: null,
				reviewedById: null,
				reviewedAt: null,
			},
			include: {
				organization: { select: { name: true, type: true } },
			},
		});
		await this.audit
			.record({
				actorUserId,
				organizationId: creative.organizationId,
				action: 'creative.submittedForReview',
				targetType: 'Creative',
				targetId: id,
				metadata: { name: creative.name },
			})
			.catch(() => undefined);
		return this.present(updated);
	}

	/** Aprova ou rejeita um criativo em revisão (ADMIN/MODERATOR). */
	async reviewCreative(
		id: string,
		input: ReviewCreativeInput,
		actorUserId: string,
		role: string,
		organizationId?: string | null,
	) {
		if (!CREATIVE_REVIEW_ROLES.has(role)) {
			throw new ForbiddenException(
				'Sem permissão para moderar criativos',
			);
		}
		const reason =
			input.decision === 'REJECTED' ? input.reason?.trim() : undefined;
		if (input.decision === 'REJECTED' && !reason) {
			throw new BadRequestException('O motivo é obrigatório ao rejeitar');
		}
		const creative = await this.findAccessible(id, role, organizationId);
		if (creative.status !== 'PENDING_REVIEW') {
			throw new ConflictException(
				'Apenas criativos em revisão podem ser aprovados ou rejeitados',
			);
		}
		const now = new Date();
		const updated = await this.prisma.creative.update({
			where: { id },
			data: {
				status: input.decision,
				reviewedById: actorUserId,
				reviewedAt: now,
				rejectionReason: input.decision === 'REJECTED' ? reason : null,
				...(input.decision === 'APPROVED' ? { confirmedAt: now } : {}),
			},
			include: {
				organization: { select: { name: true, type: true } },
			},
		});
		await this.audit
			.record({
				actorUserId,
				organizationId: creative.organizationId,
				action:
					input.decision === 'APPROVED'
						? 'creative.approved'
						: 'creative.rejected',
				targetType: 'Creative',
				targetId: id,
				metadata: {
					name: creative.name,
					...(reason ? { reason } : {}),
				},
			})
			.catch(() => undefined);
		if (creative.createdById && creative.createdById !== actorUserId) {
			await this.notifications
				.createForUser(creative.createdById, {
					type: 'CREATIVE_REVIEW',
					title:
						input.decision === 'APPROVED'
							? 'Criativo aprovado'
							: 'Criativo rejeitado',
					body:
						input.decision === 'APPROVED'
							? `O criativo "${creative.name}" foi aprovado e pode ser usado em campanhas.`
							: `O criativo "${creative.name}" foi rejeitado. Motivo: ${reason}`,
					link: `/app/anunciante/criativos/${id}`,
					organizationId: creative.organizationId,
				})
				.catch(() => undefined);
		}
		return this.present(updated);
	}

	/** Chaves a apagar, preservando objectos partilhados por deduplicação MD5. */
	private async getDestroyKeys(creative: CreativeKeys): Promise<{
		ready: string[];
		raw: string[];
	}> {
		const ready: string[] = [];
		if (creative.readyStorageKey) {
			const shared = await this.prisma.creative.count({
				where: {
					readyStorageKey: creative.readyStorageKey,
					deletedAt: null,
					id: { not: creative.id },
				},
			});
			if (shared === 0) ready.push(creative.readyStorageKey);
		}
		if (creative.thumbnailKey) {
			const shared = await this.prisma.creative.count({
				where: {
					thumbnailKey: creative.thumbnailKey,
					deletedAt: null,
					id: { not: creative.id },
				},
			});
			if (shared === 0) ready.push(creative.thumbnailKey);
		}
		const raw: string[] = [];
		const rawKey = creative.rawStorageKey ?? creative.storageKey;
		if (rawKey.startsWith('raw-uploads/')) raw.push(rawKey);
		return { ready, raw };
	}

	private async destroyKeys(
		kind: R2BucketKind,
		keys: string[],
	): Promise<{ deleted: number; failed: number }> {
		if (keys.length === 0) return { deleted: 0, failed: 0 };
		if (!this.r2.isConfigured) return { deleted: 0, failed: keys.length };
		try {
			const result = await this.r2.deleteObjects(kind, keys);
			if (result.failed.length > 0) {
				this.logger.warn(
					`Falha ao apagar ${result.failed.length} objecto(s) ${kind}: ${result.failed.join(', ')}`,
				);
			}
			return {
				deleted: result.deleted.length,
				failed: result.failed.length,
			};
		} catch (error) {
			this.logger.warn(
				`Falha ao apagar objectos ${kind}: ${error instanceof Error ? error.message : String(error)}`,
			);
			return { deleted: 0, failed: keys.length };
		}
	}

	private async destroyCreativeObjects(creative: CreativeKeys): Promise<{
		deleted: number;
		failed: number;
	}> {
		const keys = await this.getDestroyKeys(creative);
		const ready = await this.destroyKeys('ready', keys.ready);
		const raw = await this.destroyKeys('raw', keys.raw);
		return {
			deleted: ready.deleted + raw.deleted,
			failed: ready.failed + raw.failed,
		};
	}

	/**
	 * Tombstone primeiro (preservando as chaves reais para retry do cleanup),
	 * depois destroy best-effort: falha do R2 nunca desfaz a eliminação lógica.
	 */
	private async destroyCreative(
		creative: CreativeKeys & { organizationId: string },
		actorUserId: string | null,
		auditAction = 'creative.softDelete',
	): Promise<{ deleted: number; failed: number }> {
		const keys = await this.getDestroyKeys(creative);
		await this.prisma.creative.update({
			where: { id: creative.id },
			data: { deletedAt: new Date() },
		});
		const ready = await this.destroyKeys('ready', keys.ready);
		const raw = await this.destroyKeys('raw', keys.raw);
		const result = {
			deleted: ready.deleted + raw.deleted,
			failed: ready.failed + raw.failed,
		};
		await this.audit
			.record({
				actorUserId,
				organizationId: creative.organizationId,
				action: auditAction,
				targetType: 'Creative',
				targetId: creative.id,
				metadata: {
					...result,
					preservedSharedKeys: keys.ready.length === 0,
				},
			})
			.catch(() => undefined);
		return result;
	}

	async softDelete(
		id: string,
		actorUserId: string,
		role: string,
		organizationId?: string | null,
	): Promise<void> {
		await this.assertWriteAccess(actorUserId, role, organizationId);
		const creative = await this.findAccessible(id, role, organizationId);
		await this.destroyCreative(creative, actorUserId);
	}

	/** Valida todos os ids antes de apagar o primeiro. */
	async removeMany(
		ids: string[],
		actorUserId: string,
		role: string,
		organizationId?: string | null,
	): Promise<{ deleted: number }> {
		await this.assertWriteAccess(actorUserId, role, organizationId);
		const uniqueIds = [...new Set(ids)];
		const creatives = await this.prisma.creative.findMany({
			where: { id: { in: uniqueIds }, deletedAt: null },
		});
		if (creatives.length !== uniqueIds.length) {
			throw new NotFoundException('Um ou mais criativos não existem');
		}
		for (const creative of creatives) {
			this.assertAccess(creative, role, organizationId);
		}
		for (const creative of creatives) {
			await this.destroyCreative(creative, actorUserId);
		}
		return { deleted: creatives.length };
	}

	/** Destrói toda a media de uma organização (equivalente a deleteForOwner). */
	async deleteForOrganization(
		organizationId: string,
		actorUserId: string | null = null,
	): Promise<number> {
		const creatives = await this.prisma.creative.findMany({
			where: { organizationId, deletedAt: null },
		});
		for (const creative of creatives) {
			await this.destroyCreative(creative, actorUserId);
		}
		return creatives.length;
	}

	/**
	 * Limpeza completa: pendentes expirados, PROCESSING parado, raw de FAILED
	 * e READY retidos, órfãos sem linha nos dois buckets e purge de tombstones.
	 * Sem R2 configurado não toca na BD (não purga o que não pode verificar).
	 */
	async runCleanup(
		actorUserId: string | null = null,
	): Promise<MediaCleanupSummary> {
		const summary: MediaCleanupSummary = {
			pendingDeleted: 0,
			staleRequeued: 0,
			failedRawDeleted: 0,
			readyRawDeleted: 0,
			orphanDeleted: 0,
			purged: 0,
			destroyFailures: 0,
		};
		if (!this.r2.isConfigured) {
			this.logger.warn(
				'Media cleanup ignorado: Cloudflare R2 não configurado',
			);
			return summary;
		}

		const now = Date.now();
		const pendingCutoff = new Date(
			now -
				(await this.settings.getInt(
					'media.pendingTtlHours',
					this.config.get('MEDIA_PENDING_TTL_HOURS', { infer: true }),
				)) *
					HOUR_MS,
		);
		const staleCutoff = new Date(
			now -
				(await this.settings.getInt(
					'media.processingStaleMinutes',
					this.config.get('MEDIA_PROCESSING_STALE_MINUTES', {
						infer: true,
					}),
				)) *
					60_000,
		);
		const failedRawCutoff = new Date(
			now -
				(await this.settings.getInt(
					'media.failedRawTtlDays',
					this.config.get('MEDIA_FAILED_RAW_TTL_DAYS', {
						infer: true,
					}),
				)) *
					DAY_MS,
		);
		const readyRawCutoff = new Date(
			now -
				(await this.settings.getInt(
					'media.rawRetentionDays',
					this.config.get('MEDIA_RAW_RETENTION_DAYS', {
						infer: true,
					}),
				)) *
					DAY_MS,
		);
		const deletedCutoff = new Date(
			now -
				(await this.settings.getInt(
					'media.deletedRetentionDays',
					this.config.get('MEDIA_DELETED_RETENTION_DAYS', {
						infer: true,
					}),
				)) *
					DAY_MS,
		);
		const orphanCutoff = new Date(
			now -
				(await this.settings.getInt(
					'media.orphanGraceHours',
					this.config.get('MEDIA_ORPHAN_GRACE_HOURS', {
						infer: true,
					}),
				)) *
					HOUR_MS,
		);

		// 1) Pendentes nunca confirmados (expirados) -> tombstone + destroy.
		const pending = await this.prisma.creative.findMany({
			where: {
				deletedAt: null,
				processingStatus: 'UPLOADING',
				createdAt: { lt: pendingCutoff },
			},
			orderBy: { createdAt: 'asc' },
			take: 500,
		});
		for (const creative of pending) {
			const result = await this.destroyCreative(
				creative,
				actorUserId,
				'creative.cleanupPending',
			);
			summary.pendingDeleted += 1;
			summary.destroyFailures += result.failed;
		}

		// 2) PROCESSING parado (worker morto): re-enfileirar ou marcar FAILED.
		const stale = await this.prisma.creative.findMany({
			where: {
				deletedAt: null,
				processingStatus: 'PROCESSING',
				updatedAt: { lt: staleCutoff },
			},
			orderBy: { updatedAt: 'asc' },
			take: 500,
		});
		for (const creative of stale) {
			try {
				if (!creative.rawStorageKey) {
					throw new Error('Criativo sem rawStorageKey');
				}
				const head = await this.r2.headObject(
					'raw',
					creative.rawStorageKey,
				);
				if (!head) throw new Error('Objecto raw não encontrado no R2');
				await this.enqueueTranscode(
					creative.id,
					creative.createdById ?? actorUserId,
					`transcode-${creative.id}-stale-${now}`,
				);
				summary.staleRequeued += 1;
			} catch (error) {
				await this.markFailed(
					creative.id,
					(error instanceof Error
						? error.message
						: String(error)
					).slice(0, 1000),
				);
			}
		}

		// 3) Raw de FAILED além retry window: apaga objecto, mantém a linha.
		const failedRaw = await this.prisma.creative.findMany({
			where: {
				deletedAt: null,
				processingStatus: 'FAILED',
				rawStorageKey: { not: null },
				updatedAt: { lt: failedRawCutoff },
			},
			orderBy: { updatedAt: 'asc' },
			take: 500,
		});
		for (const creative of failedRaw) {
			if (!creative.rawStorageKey) continue;
			const result = await this.destroyKeys('raw', [
				creative.rawStorageKey,
			]);
			summary.destroyFailures += result.failed;
			if (result.failed === 0) {
				await this.prisma.creative.update({
					where: { id: creative.id },
					data: { rawStorageKey: null },
				});
				summary.failedRawDeleted += 1;
			}
		}

		// 4) Raw de READY além da retenção (re-crop já não é suportado).
		const readyRaw = await this.prisma.creative.findMany({
			where: {
				deletedAt: null,
				processingStatus: 'READY',
				rawStorageKey: { not: null },
				OR: [
					{ confirmedAt: { lt: readyRawCutoff } },
					{ confirmedAt: null, updatedAt: { lt: readyRawCutoff } },
				],
			},
			orderBy: { updatedAt: 'asc' },
			take: 500,
		});
		for (const creative of readyRaw) {
			if (!creative.rawStorageKey) continue;
			const result = await this.destroyKeys('raw', [
				creative.rawStorageKey,
			]);
			summary.destroyFailures += result.failed;
			if (result.failed === 0) {
				await this.prisma.creative.update({
					where: { id: creative.id },
					data: { rawStorageKey: null },
				});
				summary.readyRawDeleted += 1;
			}
		}

		// 5) Órfãos sem linha nos dois buckets, página a página.
		for (const kind of ['raw', 'ready'] as const) {
			for await (const page of this.r2.listObjectPages(kind)) {
				const candidates = page.filter(
					(entry) =>
						entry.lastModified !== undefined &&
						entry.lastModified < orphanCutoff,
				);
				if (candidates.length === 0) continue;
				const keys = candidates.map((entry) => entry.key);
				const referenced = await this.prisma.creative.findMany({
					where: {
						OR: [
							{ storageKey: { in: keys } },
							{ rawStorageKey: { in: keys } },
							{ readyStorageKey: { in: keys } },
							{ thumbnailKey: { in: keys } },
						],
					},
					select: {
						storageKey: true,
						rawStorageKey: true,
						readyStorageKey: true,
						thumbnailKey: true,
					},
				});
				const referencedKeys = new Set<string>();
				const avatarRows = await this.prisma.user.findMany({
					where: { avatarKey: { in: keys } },
					select: { avatarKey: true },
				});
				for (const row of avatarRows) {
					if (row.avatarKey) referencedKeys.add(row.avatarKey);
				}
				const orgLogoRows = await this.prisma.organization.findMany({
					where: { logoKey: { in: keys } },
					select: { logoKey: true },
				});
				for (const row of orgLogoRows) {
					if (row.logoKey) referencedKeys.add(row.logoKey);
				}
				// Contrato de chaves: só objectos referenciados por campos
				// `*storageKey`/`*Key` são protegidos aqui — inclui provas de
				// campanha/pagamento já modeladas. `Invoice.pdfUrl` é um URL
				// público, não uma chave de bucket: se PDFs passarem para o
				// bucket ready, é preciso um campo `pdfKey` antes de o
				// cleanup os poder distinguir de órfãos.
				const screenshotRows =
					await this.prisma.proofScreenshot.findMany({
						where: { storageKey: { in: keys } },
						select: { storageKey: true },
					});
				for (const row of screenshotRows) {
					referencedKeys.add(row.storageKey);
				}
				const paymentProofRows =
					await this.prisma.paymentProof.findMany({
						where: { storageKey: { in: keys } },
						select: { storageKey: true },
					});
				for (const row of paymentProofRows) {
					referencedKeys.add(row.storageKey);
				}
				for (const row of referenced) {
					referencedKeys.add(row.storageKey);
					if (row.rawStorageKey)
						referencedKeys.add(row.rawStorageKey);
					if (row.readyStorageKey)
						referencedKeys.add(row.readyStorageKey);
					if (row.thumbnailKey) referencedKeys.add(row.thumbnailKey);
				}
				const orphans = keys.filter((key) => !referencedKeys.has(key));
				if (orphans.length === 0) continue;
				const result = await this.destroyKeys(kind, orphans);
				summary.orphanDeleted += result.deleted;
				summary.destroyFailures += result.failed;
			}
		}

		// 6) Purge físico só de tombstones sem campanhas.
		const tombstones = await this.prisma.creative.findMany({
			where: { deletedAt: { lt: deletedCutoff } },
			orderBy: { deletedAt: 'asc' },
			take: 500,
		});
		for (const creative of tombstones) {
			const campaignCount = await this.prisma.campaignCreative.count({
				where: { creativeId: creative.id },
			});
			if (campaignCount > 0) continue;
			const result = await this.destroyCreativeObjects(creative);
			summary.destroyFailures += result.failed;
			await this.prisma.creative.delete({ where: { id: creative.id } });
			summary.purged += 1;
		}

		await this.audit
			.record({
				actorUserId,
				action: 'media.cleanup',
				targetType: 'Media',
				targetId: 'cleanup',
				metadata: { ...summary },
			})
			.catch(() => undefined);

		return summary;
	}
}
