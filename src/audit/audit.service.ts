import { Injectable } from '@nestjs/common';
import { getRequestId } from '../common/request-context.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ListAuditQuery } from './audit.schemas.js';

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

	/**
	 * Condição "tudo o que pertence a esta organização": linhas novas com
	 * `organizationId` preenchido e linhas legadas das acções de organização
	 * (targetType Organization, organizationId null).
	 */
	private organizationWhere(
		organizationId: string,
	): Prisma.AuditLogWhereInput {
		return {
			OR: [
				{ organizationId },
				{ targetType: 'Organization', targetId: organizationId },
			],
		};
	}

	/**
	 * Scope server-side por papel global:
	 * ADMIN vê tudo (com filtro de org opcional); MODERATOR/FLEET_MANAGER/
	 * FINANCE veem só o seu domínio + próprias acções; USER vê as próprias
	 * acções. Com `scope=organization` explícito (aba Actividade da org),
	 * qualquer membro dessa organização — qualquer papel de membro — vê toda
	 * a actividade da organização (+ as suas acções).
	 * `scope=mine` força apenas as próprias acções em qualquer papel.
	 */
	private async scopeWhere(
		actor: { userId: string; role: string },
		query: ListAuditQuery,
	): Promise<Prisma.AuditLogWhereInput> {
		const own: Prisma.AuditLogWhereInput = { actorUserId: actor.userId };
		if (query.scope === 'mine') return own;

		if (query.scope === 'organization' && query.organizationId) {
			const membership = await this.prisma.member.findFirst({
				where: {
					userId: actor.userId,
					organizationId: query.organizationId,
				},
				select: { id: true },
			});
			if (membership) {
				// Apenas actividade da organização; "A minha actividade" (mine) cobre as pessoais.
				return this.organizationWhere(query.organizationId);
			}
		}

		if (actor.role === 'ADMIN') {
			return query.organizationId
				? this.organizationWhere(query.organizationId)
				: {};
		}
		if (actor.role === 'MODERATOR') {
			return {
				OR: [
					own,
					{ targetType: { in: ['Creative', 'Campaign'] } },
					{ action: { startsWith: 'creative.' } },
					{ action: { startsWith: 'campaign.' } },
					{ action: { startsWith: 'media.' } },
				],
			};
		}
		if (actor.role === 'FLEET_MANAGER') {
			return {
				OR: [
					own,
					{
						targetType: {
							in: ['Vehicle', 'Screen', 'SimCard', 'Zone'],
						},
					},
					{ action: { startsWith: 'vehicle.' } },
					{ action: { startsWith: 'screen.' } },
					{ action: { startsWith: 'simCard.' } },
					{ action: { startsWith: 'zone.' } },
				],
			};
		}
		if (actor.role === 'FINANCE') {
			return {
				OR: [
					own,
					{
						targetType: {
							in: ['Invoice', 'PaymentProof', 'Payout'],
						},
					},
					{ action: { startsWith: 'invoice.' } },
					{ action: { startsWith: 'paymentProof.' } },
					{ action: { startsWith: 'payout.' } },
					{
						action: {
							in: [
								'org.billingProfileUpdated',
								'org.payoutProfileUpdated',
							],
						},
					},
				],
			};
		}

		// USER (não-staff) sem scope de organização: apenas as próprias acções.
		// (Com scope=organization, a verificação de membership acima já trata
		// membros de qualquer papel e cai aqui quem não é membro.)
		return own;
	}

	async list(actor: { userId: string; role: string }, query: ListAuditQuery) {
		const scope = await this.scopeWhere(actor, query);
		const filters: Prisma.AuditLogWhereInput[] = [scope];
		const isStaffScoped = [
			'MODERATOR',
			'FLEET_MANAGER',
			'FINANCE',
		].includes(actor.role);
		if (query.organizationId && isStaffScoped) {
			filters.push(this.organizationWhere(query.organizationId));
		}
		if (query.actorUserId) {
			filters.push({ actorUserId: query.actorUserId });
		}
		if (query.action) filters.push({ action: query.action });
		if (query.actionPrefix) {
			filters.push({ action: { startsWith: query.actionPrefix } });
		}
		if (query.targetType) filters.push({ targetType: query.targetType });
		if (query.targetId) filters.push({ targetId: query.targetId });
		if (query.from || query.to) {
			filters.push({
				createdAt: {
					...(query.from ? { gte: new Date(query.from) } : {}),
					...(query.to ? { lte: new Date(query.to) } : {}),
				},
			});
		}

		const where: Prisma.AuditLogWhereInput = { AND: filters };
		const [items, total] = await Promise.all([
			this.prisma.auditLog.findMany({
				where,
				include: {
					actor: {
						select: { id: true, name: true, email: true },
					},
					organization: {
						select: { id: true, name: true, type: true },
					},
				},
				orderBy: { createdAt: 'desc' },
				skip: (query.page - 1) * query.pageSize,
				take: query.pageSize,
			}),
			this.prisma.auditLog.count({ where }),
		]);

		// Fallback para registos legados (anteriores ao preenchimento de
		// organizationId nas acções de organização): a relação Prisma é por FK,
		// logo organizationId null => organization null mesmo quando o alvo é a
		// própria organização. Resolve por targetId para manter a UI informativa.
		const missingOrgIds = [
			...new Set(
				items
					.filter(
						(item) =>
							!item.organization &&
							item.targetType === 'Organization' &&
							item.targetId,
					)
					.map((item) => item.targetId),
			),
		];
		const fallbackOrgs =
			missingOrgIds.length > 0
				? await this.prisma.organization.findMany({
						where: { id: { in: missingOrgIds } },
						select: { id: true, name: true, type: true },
					})
				: [];
		const fallbackById = new Map(fallbackOrgs.map((org) => [org.id, org]));

		return {
			items: items.map((item) => ({
				...item,
				organization:
					item.organization ??
					(item.targetType === 'Organization'
						? (fallbackById.get(item.targetId) ?? null)
						: null),
				metadata: sanitizeAuditMetadata(item.metadata),
			})),
			total,
			page: query.page,
			pageSize: query.pageSize,
			totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
		};
	}
}

const SENSITIVE_METADATA_KEYS = new Set([
	'previousEmail',
	'password',
	'newPassword',
	'currentPassword',
	'token',
	'secret',
	'payoutAccountNumber',
]);

function sanitizeAuditMetadata(
	metadata: Prisma.JsonValue | null,
): Prisma.JsonValue | null {
	if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
		return metadata;
	}
	const clean: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(metadata)) {
		if (!SENSITIVE_METADATA_KEYS.has(key)) clean[key] = value;
	}
	return clean as Prisma.JsonValue;
}
