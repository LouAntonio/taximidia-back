import { createHash } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import { getRequestId } from '../common/request-context.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MediaTranscoder } from './media-transcoder.js';
import { MediaTranscodeProcessor } from './media-transcode.processor.js';
import { R2StorageService } from './r2.storage.js';

const ORG_ID = '019a0000-0000-7000-8000-0000000000aa';
const CREATIVE_ID = '019a0000-0000-7000-8000-0000000000bb';

describe('MediaTranscodeProcessor', () => {
	let processor: MediaTranscodeProcessor;
	let prisma: { creative: Record<string, jest.Mock> };
	let r2: Record<string, jest.Mock>;
	let transcoder: { transcode: jest.Mock };
	let audit: { record: jest.Mock };

	const creativeRow = (overrides: Record<string, unknown> = {}) => ({
		id: CREATIVE_ID,
		organizationId: ORG_ID,
		mimeType: 'video/mp4',
		rawStorageKey: `raw-uploads/${ORG_ID}/${CREATIVE_ID}.mp4`,
		processingStatus: 'PROCESSING',
		processingError: null,
		deletedAt: null,
		createdById: 'u1',
		cropConfigJson: null,
		...overrides,
	});

	const job = (attemptsMade = 0, attempts = 3) =>
		({
			data: { creativeId: CREATIVE_ID, correlationId: 'corr-1' },
			attemptsMade,
			opts: { attempts },
		}) as never;

	beforeEach(() => {
		prisma = {
			creative: {
				findUnique: jest.fn().mockResolvedValue(creativeRow()),
				findFirst: jest.fn().mockResolvedValue(null),
				update: jest.fn().mockResolvedValue({}),
			},
		};
		r2 = {
			headObject: jest.fn().mockResolvedValue({
				contentLength: 100,
				contentType: 'video/mp4',
			}),
			downloadToFile: jest.fn().mockResolvedValue(100),
			putObject: jest.fn().mockResolvedValue(undefined),
		};
		transcoder = {
			transcode: jest.fn().mockResolvedValue({
				output: Buffer.from('ready-bytes'),
				thumbnail: Buffer.from('thumb-bytes'),
				mimeType: 'video/mp4',
				durationSeconds: 10,
				width: 240,
				height: 80,
			}),
		};
		audit = { record: jest.fn().mockResolvedValue(undefined) };
		processor = new MediaTranscodeProcessor(
			prisma as unknown as PrismaService,
			r2 as unknown as R2StorageService,
			transcoder as unknown as MediaTranscoder,
			audit as unknown as AuditService,
		);
	});

	it('transcodifica, publica em ready-media e marca READY/PENDING_REVIEW', async () => {
		await processor.process(job());

		expect(r2.putObject).toHaveBeenCalledTimes(2);
		expect(transcoder.transcode).toHaveBeenCalledWith(
			expect.stringContaining('source.mp4'),
			'video/mp4',
			null,
			expect.stringContaining('ready.mp4'),
		);
		const expectedMd5 = createHash('md5')
			.update(Buffer.from('ready-bytes'))
			.digest('hex');
		expect(prisma.creative.update).toHaveBeenCalledWith(
			expect.objectContaining({
				where: { id: CREATIVE_ID },
				data: expect.objectContaining({
					processingStatus: 'READY',
					status: 'PENDING_REVIEW',
					fileMd5: expectedMd5,
					readyStorageKey: `ready-media/${ORG_ID}/${CREATIVE_ID}.mp4`,
				}),
			}),
		);
		expect(audit.record).toHaveBeenCalledWith(
			expect.objectContaining({
				action: 'creative.transcoded',
				metadata: expect.objectContaining({
					correlationId: 'corr-1',
					fileMd5: expectedMd5,
					deduplicated: false,
				}),
			}),
		);
	});

	it('restaura o requestId do job durante o processamento (logs/audit)', async () => {
		let requestIdDuringTranscode: string | null = null;
		transcoder.transcode.mockImplementation(async () => {
			requestIdDuringTranscode = getRequestId();
			return {
				output: Buffer.from('ready-bytes'),
				thumbnail: Buffer.from('thumb-bytes'),
				mimeType: 'video/mp4',
				durationSeconds: 10,
				width: 240,
				height: 80,
			};
		});

		await processor.process({
			data: {
				creativeId: CREATIVE_ID,
				correlationId: 'corr-1',
				requestId: 'req-transcode-9',
			},
			attemptsMade: 0,
			opts: { attempts: 3 },
		} as never);

		expect(requestIdDuringTranscode).toBe('req-transcode-9');
	});

	it('deduplica por MD5 reutilizando a ready-key de outro criativo READY', async () => {
		prisma.creative.findFirst.mockResolvedValue({
			readyStorageKey: `ready-media/${ORG_ID}/existente.mp4`,
			thumbnailKey: `ready-media/${ORG_ID}/existente-thumb.jpg`,
		});

		await processor.process(job());

		expect(r2.putObject).not.toHaveBeenCalled();
		expect(prisma.creative.update).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					readyStorageKey: `ready-media/${ORG_ID}/existente.mp4`,
				}),
			}),
		);
		expect(audit.record).toHaveBeenCalledWith(
			expect.objectContaining({
				metadata: expect.objectContaining({ deduplicated: true }),
			}),
		);
	});

	it('falha não-final mantém PROCESSING para retry da fila', async () => {
		transcoder.transcode.mockRejectedValue(new Error('ffmpeg falhou'));
		await expect(processor.process(job(0))).rejects.toThrow(
			'ffmpeg falhou',
		);

		expect(prisma.creative.update).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					processingStatus: 'PROCESSING',
					processingError: 'ffmpeg falhou',
				}),
			}),
		);
		expect(audit.record).toHaveBeenCalledWith(
			expect.objectContaining({
				action: 'creative.transcodeRetryScheduled',
			}),
		);
	});

	it('falha na última tentativa marca FAILED', async () => {
		transcoder.transcode.mockRejectedValue(new Error('ffmpeg falhou'));
		await expect(processor.process(job(2))).rejects.toThrow(
			'ffmpeg falhou',
		);

		expect(prisma.creative.update).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({ processingStatus: 'FAILED' }),
			}),
		);
		expect(audit.record).toHaveBeenCalledWith(
			expect.objectContaining({ action: 'creative.transcodeFailed' }),
		);
	});

	it('ignora criativos apagados, sem raw ou já READY', async () => {
		prisma.creative.findUnique.mockResolvedValue(
			creativeRow({ processingStatus: 'READY' }),
		);
		await processor.process(job());
		prisma.creative.findUnique.mockResolvedValue(
			creativeRow({ deletedAt: new Date() }),
		);
		await processor.process(job());
		prisma.creative.findUnique.mockResolvedValue(
			creativeRow({ rawStorageKey: null }),
		);
		await processor.process(job());

		expect(transcoder.transcode).not.toHaveBeenCalled();
		expect(prisma.creative.update).not.toHaveBeenCalled();
	});
});
