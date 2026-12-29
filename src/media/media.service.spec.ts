import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
	ServiceUnavailableException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { AuditService } from '../audit/audit.service.js';
import { requestIdStorage } from '../common/request-context.js';
import type { Env } from '../config/env.validation.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QueuesService } from '../queues/queues.service.js';
import type { SettingsService } from '../settings/settings.service.js';
import { MediaService } from './media.service.js';
import { R2StorageService } from './r2.storage.js';

const ORG_ID = '019a0000-0000-7000-8000-0000000000aa';
const CREATIVE_ID = '019a0000-0000-7000-8000-0000000000bb';

const creativeRow = (overrides: Record<string, unknown> = {}) => ({
	id: CREATIVE_ID,
	organizationId: ORG_ID,
	name: 'foto.jpg',
	type: 'IMAGE',
	mimeType: 'image/jpeg',
	storageKey: `raw-uploads/${ORG_ID}/${CREATIVE_ID}.jpg`,
	rawStorageKey: `raw-uploads/${ORG_ID}/${CREATIVE_ID}.jpg`,
	readyStorageKey: null,
	thumbnailKey: null,
	width: 240,
	height: 80,
	durationSeconds: 0,
	fileSizeBytes: 123,
	fileMd5: null,
	processingStatus: 'UPLOADING',
	processingError: null,
	status: 'DRAFT',
	deletedAt: null,
	createdById: 'u1',
	confirmedAt: null,
	createdAt: new Date(),
	updatedAt: new Date(),
	...overrides,
});

describe('MediaService', () => {
	let service: MediaService;
	let prisma: Record<string, Record<string, jest.Mock>>;
	let r2: {
		isConfigured: boolean;
		createPresignedPut: jest.Mock;
		createPresignedGet: jest.Mock;
		headObject: jest.Mock;
		deleteObjects: jest.Mock;
		publicUrl: jest.Mock;
		listObjectPages: jest.Mock;
	};
	let queues: { enqueue: jest.Mock };
	let audit: { record: jest.Mock };
	let notifications: { createForUser: jest.Mock };

	const uploadInput = {
		filename: 'foto.jpg',
		mimeType: 'image/jpeg' as const,
		fileSizeBytes: 123,
	};

	beforeEach(() => {
		prisma = {
			organization: {
				findUnique: jest.fn().mockResolvedValue({
					type: 'ADVERTISER',
					deletedAt: null,
					suspendedAt: null,
				}),
				findMany: jest.fn().mockResolvedValue([]),
			},
			member: {
				findFirst: jest.fn().mockResolvedValue({ role: 'owner' }),
			},
			creative: {
				create: jest
					.fn()
					.mockImplementation(
						async ({ data }: { data: unknown }) => data,
					),
				findFirst: jest.fn().mockResolvedValue(creativeRow()),
				findMany: jest.fn().mockResolvedValue([]),
				update: jest.fn().mockResolvedValue({}),
				updateMany: jest.fn().mockResolvedValue({ count: 1 }),
				delete: jest.fn().mockResolvedValue({}),
				count: jest.fn().mockResolvedValue(0),
				groupBy: jest.fn().mockResolvedValue([]),
			},
			campaignCreative: { count: jest.fn().mockResolvedValue(0) },
			user: { findMany: jest.fn().mockResolvedValue([]) },
			proofScreenshot: {
				findMany: jest.fn().mockResolvedValue([]),
			},
			paymentProof: {
				findMany: jest.fn().mockResolvedValue([]),
			},
		};
		r2 = {
			isConfigured: true,
			createPresignedPut: jest.fn().mockResolvedValue({
				url: 'https://r2.example/put',
				key: 'raw-key',
				expiresIn: 900,
			}),
			createPresignedGet: jest
				.fn()
				.mockResolvedValue('https://r2.example/get'),
			headObject: jest.fn().mockResolvedValue({
				contentLength: 123,
				contentType: 'image/jpeg',
				lastModified: new Date(),
			}),
			deleteObjects: jest
				.fn()
				.mockImplementation(async (_kind, keys: string[]) => ({
					deleted: keys,
					failed: [],
				})),
			publicUrl: jest.fn(() => null),
			listObjectPages: jest.fn(() => (async function* () {})()),
		};
		queues = { enqueue: jest.fn().mockResolvedValue(undefined) };
		audit = { record: jest.fn().mockResolvedValue(undefined) };
		const config = {
			get: jest.fn(
				(key: string) =>
					({
						MEDIA_PENDING_TTL_HOURS: 24,
						MEDIA_PROCESSING_STALE_MINUTES: 30,
						MEDIA_FAILED_RAW_TTL_DAYS: 7,
						MEDIA_RAW_RETENTION_DAYS: 15,
						MEDIA_DELETED_RETENTION_DAYS: 30,
						MEDIA_ORPHAN_GRACE_HOURS: 24,
					})[key],
			),
		};
		const settings = {
			getInt: jest.fn(async (_key: string, fallback: number) => fallback),
		} as unknown as SettingsService;
		notifications = {
			createForUser: jest.fn().mockResolvedValue({}),
		};
		const notificationsService =
			notifications as unknown as NotificationsService;
		service = new MediaService(
			prisma as unknown as PrismaService,
			r2 as unknown as R2StorageService,
			queues as unknown as QueuesService,
			audit as unknown as AuditService,
			config as unknown as ConfigService<Env, true>,
			settings,
			notificationsService,
		);
	});

	it('createUpload regista o criativo e emite presigned PUT', async () => {
		const result = await service.createUpload(
			uploadInput,
			'u1',
			ORG_ID,
			'USER',
		);
		expect(result.uploadUrl).toBe('https://r2.example/put');
		expect(result.rawStorageKey).toContain(`raw-uploads/${ORG_ID}/`);
		expect(prisma.creative.create).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					organizationId: ORG_ID,
					processingStatus: 'UPLOADING',
				}),
			}),
		);
	});

	it('createUpload compensa apagando a linha se o presign falhar', async () => {
		r2.createPresignedPut.mockRejectedValueOnce(new Error('r2 em baixo'));
		await expect(
			service.createUpload(uploadInput, 'u1', ORG_ID, 'USER'),
		).rejects.toThrow('r2 em baixo');
		expect(prisma.creative.delete).toHaveBeenCalledWith({
			where: { id: expect.any(String) },
		});
	});

	it('sem R2 configurado devolve 503', async () => {
		r2.isConfigured = false;
		await expect(
			service.createUpload(uploadInput, 'u1', ORG_ID, 'USER'),
		).rejects.toBeInstanceOf(ServiceUnavailableException);
	});

	it('bloqueia FLEET_PARTNER, viewer e organização suspensa na escrita', async () => {
		prisma.organization.findUnique.mockResolvedValue({
			type: 'FLEET_PARTNER',
			deletedAt: null,
			suspendedAt: null,
		});
		await expect(
			service.createUpload(uploadInput, 'u1', ORG_ID, 'USER'),
		).rejects.toBeInstanceOf(ForbiddenException);

		prisma.organization.findUnique.mockResolvedValue({
			type: 'ADVERTISER',
			deletedAt: null,
			suspendedAt: null,
		});
		prisma.member.findFirst.mockResolvedValue({ role: 'viewer' });
		await expect(
			service.createUpload(uploadInput, 'u1', ORG_ID, 'USER'),
		).rejects.toBeInstanceOf(ForbiddenException);

		prisma.organization.findUnique.mockResolvedValue({
			type: 'ADVERTISER',
			deletedAt: null,
			suspendedAt: new Date(),
		});
		await expect(
			service.createUpload(uploadInput, 'u1', ORG_ID, 'USER'),
		).rejects.toThrow('Organização suspensa');
	});

	it('completeUpload é idempotente quando já está READY ou PROCESSING', async () => {
		prisma.creative.findFirst.mockResolvedValue(
			creativeRow({
				processingStatus: 'READY',
				readyStorageKey: `ready-media/${ORG_ID}/x.jpg`,
			}),
		);
		r2.publicUrl.mockReturnValue('https://cdn.example/x.jpg');
		const ready = await service.completeUpload(
			CREATIVE_ID,
			'admin',
			'ADMIN',
		);
		expect(ready.url).toBe('https://cdn.example/x.jpg');
		expect(queues.enqueue).not.toHaveBeenCalled();

		prisma.creative.findFirst.mockResolvedValue(
			creativeRow({ processingStatus: 'PROCESSING' }),
		);
		await service.completeUpload(CREATIVE_ID, 'admin', 'ADMIN');
		expect(queues.enqueue).not.toHaveBeenCalled();
		expect(r2.headObject).not.toHaveBeenCalled();
	});

	it('completeUpload reclama UPLOADING e enfileira a transcodificação', async () => {
		await service.completeUpload(CREATIVE_ID, 'admin', 'ADMIN');
		expect(prisma.creative.updateMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: expect.objectContaining({
					processingStatus: 'UPLOADING',
				}),
				data: expect.objectContaining({
					processingStatus: 'PROCESSING',
				}),
			}),
		);
		expect(queues.enqueue).toHaveBeenCalledWith(
			'media-transcode',
			'transcode',
			expect.objectContaining({
				creativeId: CREATIVE_ID,
				correlationId: expect.any(String),
			}),
			expect.objectContaining({ jobId: `transcode-${CREATIVE_ID}` }),
		);
	});

	it('completeUpload de FAILED exige retry e objecto oversize falha', async () => {
		prisma.creative.findFirst.mockResolvedValue(
			creativeRow({ processingStatus: 'FAILED' }),
		);
		await expect(
			service.completeUpload(CREATIVE_ID, 'admin', 'ADMIN'),
		).rejects.toBeInstanceOf(ConflictException);

		prisma.creative.findFirst.mockResolvedValue(creativeRow());
		r2.headObject.mockResolvedValue({
			contentLength: 200 * 1024 * 1024,
			contentType: 'image/jpeg',
		});
		await expect(
			service.completeUpload(CREATIVE_ID, 'admin', 'ADMIN'),
		).rejects.toBeInstanceOf(BadRequestException);
		expect(prisma.creative.update).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({ processingStatus: 'FAILED' }),
			}),
		);
	});

	it('retryProcessing re-enfileira FAILED com correlationId do request', async () => {
		prisma.creative.findFirst.mockResolvedValue(
			creativeRow({ processingStatus: 'FAILED' }),
		);
		await requestIdStorage.run('req-media', () =>
			service.retryProcessing(CREATIVE_ID, 'admin', 'ADMIN'),
		);
		expect(queues.enqueue).toHaveBeenCalledWith(
			'media-transcode',
			'transcode',
			expect.objectContaining({ correlationId: 'req-media' }),
			expect.objectContaining({
				jobId: expect.stringContaining(
					`transcode-${CREATIVE_ID}-retry-`,
				),
			}),
		);

		prisma.creative.findFirst.mockResolvedValue(
			creativeRow({ processingStatus: 'READY' }),
		);
		await expect(
			service.retryProcessing(CREATIVE_ID, 'admin', 'ADMIN'),
		).rejects.toBeInstanceOf(BadRequestException);
	});

	it('softDelete preserva chaves partilhadas por deduplicação MD5', async () => {
		const shared = creativeRow({
			processingStatus: 'READY',
			readyStorageKey: `ready-media/${ORG_ID}/shared.mp4`,
			thumbnailKey: `ready-media/${ORG_ID}/shared-thumb.jpg`,
		});
		prisma.creative.findFirst.mockResolvedValue(shared);
		prisma.creative.count.mockResolvedValue(1);

		await service.softDelete(CREATIVE_ID, 'admin', 'ADMIN');

		expect(prisma.creative.update).toHaveBeenCalledWith({
			where: { id: CREATIVE_ID },
			data: { deletedAt: expect.any(Date) },
		});
		expect(r2.deleteObjects).not.toHaveBeenCalledWith(
			'ready',
			expect.anything(),
		);
		expect(r2.deleteObjects).toHaveBeenCalledWith('raw', [
			`raw-uploads/${ORG_ID}/${CREATIVE_ID}.jpg`,
		]);
	});

	it('softDelete apaga ready/thumbnail quando nenhuma linha os partilha', async () => {
		prisma.creative.findFirst.mockResolvedValue(
			creativeRow({
				processingStatus: 'READY',
				readyStorageKey: `ready-media/${ORG_ID}/x.mp4`,
				thumbnailKey: `ready-media/${ORG_ID}/x-thumb.jpg`,
			}),
		);
		prisma.creative.count.mockResolvedValue(0);

		await service.softDelete(CREATIVE_ID, 'admin', 'ADMIN');

		expect(r2.deleteObjects).toHaveBeenCalledWith('ready', [
			`ready-media/${ORG_ID}/x.mp4`,
			`ready-media/${ORG_ID}/x-thumb.jpg`,
		]);
	});

	it('bloqueia FLEET_MANAGER e FINANCE nas mutações de media', async () => {
		for (const role of ['FLEET_MANAGER', 'FINANCE']) {
			await expect(
				service.createUpload(uploadInput, 'u1', ORG_ID, role),
			).rejects.toBeInstanceOf(ForbiddenException);
			await expect(
				service.softDelete(CREATIVE_ID, 'u1', role, ORG_ID),
			).rejects.toBeInstanceOf(ForbiddenException);
			await expect(
				service.removeMany([CREATIVE_ID], 'u1', role, ORG_ID),
			).rejects.toBeInstanceOf(ForbiddenException);
		}
		expect(prisma.creative.create).not.toHaveBeenCalled();
	});

	it('MODERATOR lê globalmente mas não escreve cross-organização', async () => {
		prisma.creative.findMany.mockResolvedValue([creativeRow()]);
		const all = await service.findAll('MODERATOR');
		expect(all.items).toHaveLength(1);
		expect(all.total).toBe(0);
		expect(prisma.creative.findMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: { deletedAt: null },
			}),
		);
		// Sem organização activa, MODERATOR não completa uploads alheios.
		await expect(
			service.completeUpload(CREATIVE_ID, 'mod1', 'MODERATOR'),
		).rejects.toBeInstanceOf(ForbiddenException);
		// FLEET_MANAGER só vê a organização activa (nunca listagem global).
		prisma.creative.findMany.mockClear();
		prisma.creative.findMany.mockResolvedValue([]);
		await service.findAll('FLEET_MANAGER', ORG_ID);
		expect(prisma.creative.findMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: {
					deletedAt: null,
					organizationId: { in: [ORG_ID] },
				},
			}),
		);
	});

	it('submitForReview envia criativo READY em rascunho para revisão', async () => {
		prisma.creative.findFirst.mockResolvedValue(
			creativeRow({ processingStatus: 'READY' }),
		);
		prisma.creative.update.mockResolvedValue(
			creativeRow({
				processingStatus: 'READY',
				status: 'PENDING_REVIEW',
			}),
		);
		await service.submitForReview(CREATIVE_ID, 'u1', 'USER', ORG_ID);
		expect(prisma.creative.update).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					status: 'PENDING_REVIEW',
					rejectionReason: null,
				}),
			}),
		);
		expect(audit.record).toHaveBeenCalledWith(
			expect.objectContaining({ action: 'creative.submittedForReview' }),
		);
	});

	it('submitForReview bloqueia criativo ainda não processado', async () => {
		prisma.creative.findFirst.mockResolvedValue(
			creativeRow({ processingStatus: 'UPLOADING' }),
		);
		await expect(
			service.submitForReview(CREATIVE_ID, 'u1', 'USER', ORG_ID),
		).rejects.toBeInstanceOf(BadRequestException);
	});

	it('reviewCreative aprova como MODERATOR e notifica o criador', async () => {
		prisma.creative.findFirst.mockResolvedValue(
			creativeRow({
				processingStatus: 'READY',
				status: 'PENDING_REVIEW',
			}),
		);
		prisma.creative.update.mockResolvedValue(
			creativeRow({ processingStatus: 'READY', status: 'APPROVED' }),
		);
		await service.reviewCreative(
			CREATIVE_ID,
			{ decision: 'APPROVED' },
			'mod1',
			'MODERATOR',
			undefined,
		);
		expect(prisma.creative.update).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					status: 'APPROVED',
					reviewedById: 'mod1',
				}),
			}),
		);
		expect(audit.record).toHaveBeenCalledWith(
			expect.objectContaining({ action: 'creative.approved' }),
		);
		expect(notifications.createForUser).toHaveBeenCalledWith(
			'u1',
			expect.objectContaining({ type: 'CREATIVE_REVIEW' }),
		);
	});

	it('reviewCreative rejeita sem motivo e bloqueia USER', async () => {
		await expect(
			service.reviewCreative(
				CREATIVE_ID,
				{ decision: 'REJECTED' },
				'mod1',
				'MODERATOR',
				undefined,
			),
		).rejects.toBeInstanceOf(BadRequestException);
		await expect(
			service.reviewCreative(
				CREATIVE_ID,
				{ decision: 'APPROVED' },
				'u1',
				'USER',
				ORG_ID,
			),
		).rejects.toBeInstanceOf(ForbiddenException);
	});

	it('runCleanup sem R2 não toca na base de dados', async () => {
		r2.isConfigured = false;
		const summary = await service.runCleanup();
		expect(summary).toEqual({
			pendingDeleted: 0,
			staleRequeued: 0,
			failedRawDeleted: 0,
			readyRawDeleted: 0,
			orphanDeleted: 0,
			purged: 0,
			destroyFailures: 0,
		});
		expect(prisma.creative.findMany).not.toHaveBeenCalled();
	});

	it('runCleanup apaga pendentes expirados e audita o resumo', async () => {
		prisma.creative.findMany.mockImplementation(
			async (args: { where?: { processingStatus?: string } }) =>
				args.where?.processingStatus === 'UPLOADING'
					? [creativeRow()]
					: [],
		);
		const summary = await service.runCleanup('admin');
		expect(summary.pendingDeleted).toBe(1);
		expect(prisma.creative.update).toHaveBeenCalledWith({
			where: { id: CREATIVE_ID },
			data: { deletedAt: expect.any(Date) },
		});
		expect(audit.record).toHaveBeenCalledWith(
			expect.objectContaining({ action: 'media.cleanup' }),
		);
	});

	it('runCleanup não apaga objectos referenciados por ProofScreenshot/PaymentProof', async () => {
		const old = new Date(Date.now() - 48 * 3600_000);
		const orphanKey = `ready-media/${ORG_ID}/orfao.jpg`;
		const screenshotKey = `ready-media/${ORG_ID}/proof.jpg`;
		const paymentKey = `ready-media/${ORG_ID}/payment.jpg`;
		r2.listObjectPages.mockImplementation(() =>
			(async function* () {
				yield [
					{ key: orphanKey, lastModified: old },
					{ key: screenshotKey, lastModified: old },
					{ key: paymentKey, lastModified: old },
				];
			})(),
		);
		(prisma as any).proofScreenshot.findMany.mockResolvedValue([
			{ storageKey: screenshotKey },
		]);
		(prisma as any).paymentProof.findMany.mockResolvedValue([
			{ storageKey: paymentKey },
		]);

		const summary = await service.runCleanup('admin');

		expect(summary.orphanDeleted).toBeGreaterThanOrEqual(1);
		const deletedKeys = r2.deleteObjects.mock.calls.flatMap(
			(call: unknown[]) => call[1] as string[],
		);
		expect(deletedKeys).toContain(orphanKey);
		expect(deletedKeys).not.toContain(screenshotKey);
		expect(deletedKeys).not.toContain(paymentKey);
	});
});
