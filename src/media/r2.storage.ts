import {
	DeleteObjectCommand,
	GetObjectCommand,
	HeadObjectCommand,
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
	} | null> {
		const client = this.requireClient();
		try {
			const result = await client.send(
				new HeadObjectCommand({ Bucket: this.bucket(kind), Key: key }),
			);
			return {
				contentLength: result.ContentLength ?? 0,
				contentType: result.ContentType,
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

	async deleteObjects(kind: R2BucketKind, keys: string[]): Promise<void> {
		if (keys.length === 0) return;
		const client = this.requireClient();
		await Promise.all(
			keys.map(async (Key) => {
				try {
					await client.send(
						new DeleteObjectCommand({
							Bucket: this.bucket(kind),
							Key,
						}),
					);
				} catch (error) {
					const status = (
						error as { $metadata?: { httpStatusCode?: number } }
					).$metadata?.httpStatusCode;
					if (status !== 404) throw error;
				}
			}),
		);
	}

	publicUrl(key: string | null | undefined): string | null {
		if (!key) return null;
		return this.publicBaseUrl
			? `${this.publicBaseUrl.replace(/\/$/, '')}/${key}`
			: null;
	}
}
