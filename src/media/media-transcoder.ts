import { readFile } from 'node:fs/promises';
import { execa } from 'execa';
import sharp from 'sharp';
import { z } from 'zod';
import { MEDIA_HEIGHT, MEDIA_WIDTH } from './media.schemas.js';

const cropSchema = z.object({
	x: z.number().nonnegative(),
	y: z.number().nonnegative(),
	width: z.number().positive(),
	height: z.number().positive(),
});

export interface TranscodeResult {
	output: Buffer;
	thumbnail: Buffer;
	mimeType: 'video/mp4' | 'image/jpeg';
	durationSeconds: number;
	width: number;
	height: number;
}

/** Invoca ffmpeg/ffprobe (via execa) e sharp; nenhum processamento bloqueante no pedido HTTP. */
export class MediaTranscoder {
	async transcode(
		inputPath: string,
		mimeType: string,
		cropConfig: unknown,
		outputPath: string,
	): Promise<TranscodeResult> {
		const crop = cropSchema.safeParse(cropConfig);
		const cropFilter = crop.success
			? `crop=${Math.round(crop.data.width)}:${Math.round(crop.data.height)}:${Math.round(crop.data.x)}:${Math.round(crop.data.y)},`
			: '';

		if (mimeType.startsWith('video/')) {
			return this.transcodeVideo(inputPath, outputPath, cropFilter);
		}
		return this.transcodeImage(
			inputPath,
			crop.success ? crop.data : undefined,
		);
	}

	private async transcodeVideo(
		inputPath: string,
		outputPath: string,
		cropFilter: string,
	): Promise<TranscodeResult> {
		const scaleFilter = `scale=${MEDIA_WIDTH}:${MEDIA_HEIGHT}:force_original_aspect_ratio=increase,crop=${MEDIA_WIDTH}:${MEDIA_HEIGHT}`;

		const streamProbe = await execa(
			'ffprobe',
			[
				'-v',
				'error',
				'-select_streams',
				'v:0',
				'-show_entries',
				'stream=codec_type',
				'-of',
				'default=noprint_wrappers=1:nokey=1',
				inputPath,
			],
			{ timeout: 60_000 },
		);
		if (
			!streamProbe.stdout
				.split('\n')
				.some((line) => line.trim() === 'video')
		) {
			throw new Error('Sem stream de vídeo válido');
		}

		const probe = await execa(
			'ffprobe',
			[
				'-v',
				'error',
				'-show_entries',
				'format=duration',
				'-of',
				'default=noprint_wrappers=1:nokey=1',
				inputPath,
			],
			{ timeout: 60_000 },
		);
		const durationSeconds = Math.max(
			0,
			Math.round(Number(probe.stdout) || 0),
		);
		if (durationSeconds > 120) {
			throw new Error('Vídeo excede a duração máxima de 120 segundos');
		}

		await execa(
			'ffmpeg',
			[
				'-y',
				'-i',
				inputPath,
				'-vf',
				`${cropFilter}${scaleFilter}`,
				'-c:v',
				'libx264',
				'-preset',
				'veryfast',
				'-crf',
				'23',
				'-pix_fmt',
				'yuv420p',
				'-r',
				'30',
				'-an',
				'-movflags',
				'+faststart',
				outputPath,
			],
			{ timeout: 180_000 },
		);

		const frame = await execa(
			'ffmpeg',
			[
				'-i',
				inputPath,
				'-vf',
				`${cropFilter}${scaleFilter}`,
				'-frames:v',
				'1',
				'-f',
				'image2pipe',
				'-vcodec',
				'mjpeg',
				'pipe:1',
			],
			{ encoding: 'buffer', timeout: 60_000 },
		);
		const thumbnail = await sharp(frame.stdout as Buffer)
			.jpeg({ quality: 80 })
			.toBuffer();

		return {
			output: await readFile(outputPath),
			thumbnail,
			mimeType: 'video/mp4',
			durationSeconds,
			width: MEDIA_WIDTH,
			height: MEDIA_HEIGHT,
		};
	}

	private async transcodeImage(
		inputPath: string,
		crop:
			{ x: number; y: number; width: number; height: number } | undefined,
	): Promise<TranscodeResult> {
		const bytes = await readFile(inputPath);
		// rotate() primeiro: aplica a orientação EXIF antes de qualquer recorte.
		let pipeline = sharp(bytes, { failOn: 'error' }).rotate();
		if (crop) {
			pipeline = pipeline.extract({
				left: Math.round(crop.x),
				top: Math.round(crop.y),
				width: Math.round(crop.width),
				height: Math.round(crop.height),
			});
		}
		const output = await pipeline
			.resize(MEDIA_WIDTH, MEDIA_HEIGHT, { fit: 'cover' })
			.jpeg({ quality: 85, mozjpeg: true })
			.toBuffer();
		const thumbnail = await sharp(output)
			.resize(120, 40, { fit: 'cover' })
			.jpeg({ quality: 75 })
			.toBuffer();

		return {
			output,
			thumbnail,
			mimeType: 'image/jpeg',
			durationSeconds: 0,
			width: MEDIA_WIDTH,
			height: MEDIA_HEIGHT,
		};
	}
}
