import { Injectable } from '@nestjs/common';
import { getRequestId } from '../common/request-context.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface AuditEntry {
	actorUserId?: string | null;
	organizationId?: string | null;
	action: string;
	targetType: string;
	targetId: string;
	metadata?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
	constructor(private readonly prisma: PrismaService) {}

	async record(entry: AuditEntry): Promise<void> {
		const requestId = getRequestId();
		const metadata =
			requestId || entry.metadata
				? {
						...(requestId ? { requestId } : {}),
						...entry.metadata,
					}
				: undefined;
		await this.prisma.auditLog.create({
			data: {
				actorUserId: entry.actorUserId ?? null,
				organizationId: entry.organizationId ?? null,
				action: entry.action,
				targetType: entry.targetType,
				targetId: entry.targetId,
				metadata: metadata as Prisma.InputJsonValue | undefined,
			},
		});
	}
}
