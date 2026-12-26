import { createWriteStream } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
	DeleteObjectsCommand,
	GetObjectCommand,
	HeadObjectCommand,
	ListObjectsV2Command,
	PutObjectCommand,
	S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
	Injectable,
	OnModuleDestroy,
	ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation.js';

export type R2BucketKind = 'raw' | 'ready';

export interface PresignedUpload {
	url: string;
	key: string;
	expiresIn: number;
}

export interface R2ObjectInfo {
	key: string;
	size: number;
	lastModified: Date | undefined;
}

export interface DeleteObjectsResult {
	deleted: string[];
	failed: string[];
}

@Injectable()
export class R2StorageService implements OnModuleDestroy {
	private readonly client: S3Client | null;
	private readonly buckets: Record<R2BucketKind, string>;
	private readonly presignExpiresIn: number;
	private readonly publicBaseUrl: string | undefined;

	constructor(config: ConfigService<Env, true>) {
		const accessKeyId = config.get('R2_ACCESS_KEY_ID', { infer: true });
		const secretAccessKey = config.get('R2_SECRET_ACCESS_KEY', {
			infer: true,
		});
		const accountId = config.get('R2_ACCOUNT_ID', { infer: true });
		const endpoint =
			config.get('R2_ENDPOINT', { infer: true }) ??
			(accountId
				? `https://${accountId}.r2.cloudflarestorage.com`
				: undefined);

		this.client =
			accessKeyId && secretAccessKey && endpoint
				? new S3Client({
						region: 'auto',
						endpoint,
						credentials: { accessKeyId, secretAccessKey },
					})
				: null;
		this.buckets = {
			raw: config.get('R2_RAW_BUCKET', { infer: true }),
			ready: config.get('R2_READY_BUCKET', { infer: true }),
		};
		this.presignExpiresIn = config.get('R2_PRESIGN_EXPIRES_IN', {
			infer: true,
		});
		this.publicBaseUrl = config.get('R2_PUBLIC_BASE_URL', { infer: true });
	}

	onModuleDestroy(): void {
		this.client?.destroy();
	}

	get isConfigured(): boolean {
		return this.client !== null;
	}

	private bucket(kind: R2BucketKind): string {
		return this.buckets[kind];
	}

	private requireClient(): S3Client {
		if (!this.client) {
			throw new ServiceUnavailableException(
				'Cloudflare R2 não configurado (R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY)',
			);
		}
		return this.client;
	}

	/** Presigned PUT para o React enviar directamente para `raw-uploads`. */
	async createPresignedPut(
		key: string,
		contentType: string,
	): Promise<PresignedUpload> {
		const client = this.requireClient();
		const command = new PutObjectCommand({
			Bucket: this.bucket('raw'),
			Key: key,
			ContentType: contentType,
		});
		const url = await getSignedUrl(client, command, {
			expiresIn: this.presignExpiresIn,
			signableHeaders: new Set(['content-type']),
		});
		return { url, key, expiresIn: this.presignExpiresIn };
	}

	async headObject(
		kind: R2BucketKind,
		key: string,
	): Promise<{
		contentLength: number;
		contentType: string | undefined;
		lastModified: Date | undefined;
		etag: string | undefined;
	} | null> {
		const client = this.requireClient();
		try {
			const result = await client.send(
				new HeadObjectCommand({ Bucket: this.bucket(kind), Key: key }),
			);
			return {
				contentLength: result.ContentLength ?? 0,
				contentType: result.ContentType,
				lastModified: result.LastModified,
				etag: result.ETag,
			};
		} catch (error) {
			if (
				typeof error === 'object' &&
				error !== null &&
				'$metadata' in error &&
				(error as { $metadata?: { httpStatusCode?: number } }).$metadata
					?.httpStatusCode === 404
			) {
				return null;
			}
			throw error;
		}
	}

	async getObject(kind: R2BucketKind, key: string): Promise<Buffer> {
		const client = this.requireClient();
		const result = await client.send(
			new GetObjectCommand({ Bucket: this.bucket(kind), Key: key }),
		);
		if (!result.Body) {
			throw new Error(`R2 object without body: ${key}`);
		}
		return Buffer.from(await result.Body.transformToByteArray());
	}

	async putObject(
		kind: R2BucketKind,
		key: string,
		body: Buffer,
		contentType: string,
	): Promise<void> {
		const client = this.requireClient();
		await client.send(
			new PutObjectCommand({
				Bucket: this.bucket(kind),
				Key: key,
				Body: body,
				ContentType: contentType,
			}),
		);
	}

	/** Eliminação em lote (máx. 1000/pedido); falhas são devolvidas, nunca lançadas. */
	async deleteObjects(
		kind: R2BucketKind,
		keys: string[],
	): Promise<DeleteObjectsResult> {
		const result: DeleteObjectsResult = { deleted: [], failed: [] };
		if (keys.length === 0) return result;
		const client = this.requireClient();
		for (let i = 0; i < keys.length; i += 1000) {
			const chunk = keys.slice(i, i + 1000);
			try {
				const response = await client.send(
					new DeleteObjectsCommand({
						Bucket: this.bucket(kind),
						Delete: {
							Objects: chunk.map((Key) => ({ Key })),
							Quiet: true,
						},
					}),
				);
				const failedKeys = new Set(
					(response.Errors ?? []).map((entry) => entry.Key),
				);
				for (const key of chunk) {
					if (failedKeys.has(key)) result.failed.push(key);
					else result.deleted.push(key);
				}
			} catch {
				result.failed.push(...chunk);
			}
		}
		return result;
	}

	/** GET assinado para previews privados (ex.: raw em moderação). */
	async createPresignedGet(
		kind: R2BucketKind,
		key: string,
		expiresIn = this.presignExpiresIn,
	): Promise<string> {
		const client = this.requireClient();
		return getSignedUrl(
			client,
			new GetObjectCommand({ Bucket: this.bucket(kind), Key: key }),
			{ expiresIn },
		);
	}

	/** Páginas de 1000 objectos via ContinuationToken; consumo página-a-página no cleanup. */
	async *listObjectPages(
		kind: R2BucketKind,
		prefix = '',
	): AsyncGenerator<R2ObjectInfo[]> {
		const client = this.requireClient();
		let continuationToken: string | undefined;
		do {
			const page = await client.send(
				new ListObjectsV2Command({
					Bucket: this.bucket(kind),
					Prefix: prefix || undefined,
					ContinuationToken: continuationToken,
					MaxKeys: 1000,
				}),
			);
			yield (page.Contents ?? [])
				.filter((entry) => entry.Key)
				.map((entry) => ({
					key: entry.Key as string,
					size: entry.Size ?? 0,
					lastModified: entry.LastModified,
				}));
			continuationToken = page.IsTruncated
				? page.NextContinuationToken
				: undefined;
		} while (continuationToken);
	}

	/** Streaming para disco com limite rígido de bytes (nada de Buffer em memória). */
	async downloadToFile(
		kind: R2BucketKind,
		key: string,
		destinationPath: string,
		maxBytes: number,
	): Promise<number> {
		const client = this.requireClient();
		const result = await client.send(
			new GetObjectCommand({ Bucket: this.bucket(kind), Key: key }),
		);
		if (!result.Body) {
			throw new Error(`R2 object without body: ${key}`);
		}
		if ((result.ContentLength ?? 0) > maxBytes) {
			throw new Error(`Object exceeds ${maxBytes} bytes: ${key}`);
		}
		let total = 0;
		const guard = new Transform({
			transform(chunk: Buffer, _encoding, callback) {
				total += chunk.length;
				if (total > maxBytes) {
					callback(
						new Error(`Object exceeds ${maxBytes} bytes: ${key}`),
					);
					return;
				}
				callback(null, chunk);
			},
		});
		await pipeline(
			Readable.fromWeb(
				result.Body.transformToWebStream() as Parameters<
					typeof Readable.fromWeb
				>[0],
			),
			guard,
			createWriteStream(destinationPath),
		);
		return total;
	}

	publicUrl(key: string | null | undefined): string | null {
		if (!key) return null;
		return this.publicBaseUrl
			? `${this.publicBaseUrl.replace(/\/$/, '')}/${key}`
			: null;
	}
}
