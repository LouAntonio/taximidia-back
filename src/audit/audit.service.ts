import { Injectable } from '@nestjs/common';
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
		await this.prisma.auditLog.create({
			data: {
				actorUserId: entry.actorUserId ?? null,
				organizationId: entry.organizationId ?? null,
				action: entry.action,
				targetType: entry.targetType,
				targetId: entry.targetId,
				metadata: (entry.metadata ?? undefined) as
					Prisma.InputJsonValue | undefined,
			},
		});
	}
}
