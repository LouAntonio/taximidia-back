import { ForbiddenException, Injectable } from '@nestjs/common';
import type { UserSession } from '@thallesp/nestjs-better-auth';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { DashboardQuery } from './dashboard.schemas.js';

type Kpi = { label: string; value: number; hint?: string };
type SeriesPoint = { date: string; [k: string]: string | number };

function dayStart(daysAgo: number): Date {
	const d = new Date();
	d.setUTCHours(0, 0, 0, 0);
	d.setUTCDate(d.getUTCDate() - daysAgo);
	return d;
}

function toIsoDay(value: unknown): string {
	if (value instanceof Date) return value.toISOString().slice(0, 10);
	return String(value).slice(0, 10);
}

function fillSeries(
	rows: Array<Record<string, unknown>>,
	days: number,
	keys: string[],
	dateKey = 'day',
): SeriesPoint[] {
	const byDay = new Map<string, Record<string, unknown>>();
	for (const row of rows) {
		byDay.set(toIsoDay(row[dateKey]), row);
	}
	const out: SeriesPoint[] = [];
	for (let i = days - 1; i >= 0; i--) {
		const day = toIsoDay(dayStart(i));
		const row = byDay.get(day);
		const point: SeriesPoint = { date: day };
		for (const key of keys) point[key] = Number(row?.[key] ?? 0);
		out.push(point);
	}
	return out;
}

@Injectable()
export class DashboardService {
	constructor(private readonly prisma: PrismaService) {}

	private async requireOrg(
		session: UserSession,
		type: 'ADVERTISER' | 'FLEET_PARTNER',
		queryOrgId?: string,
	) {
		const orgId = queryOrgId ?? session.session?.activeOrganizationId;
		if (!orgId)
			throw new ForbiddenException('Organização activa obrigatória');
		const org = await this.prisma.organization.findFirst({
			where: { id: orgId, deletedAt: null, suspendedAt: null, type },
			select: { id: true, name: true, type: true },
		});
		if (!org) throw new ForbiddenException('Organização activa inválida');

		const role = String((session.user as { role?: string }).role ?? 'USER');
		if (role === 'ADMIN') return org;

		const member = await this.prisma.member.findFirst({
			where: { organizationId: orgId, userId: session.user.id },
			select: { id: true },
		});
		if (!member) throw new ForbiddenException('Sem acesso à organização');
		return org;
	}

	async admin(query: DashboardQuery) {
		const since = dayStart(query.days);
		const since7 = dayStart(7);
		const [
			users,
			orgs,
			vehicles,
			screens,
			simCards,
			creativesPending,
			audit7d,
			creativesByStatus,
			recentAudit,
			seriesRows,
		] = await Promise.all([
			this.prisma.user.count({ where: { deletedAt: null } }),
			this.prisma.organization.count({ where: { deletedAt: null } }),
			this.prisma.vehicle.count({ where: { deletedAt: null } }),
			this.prisma.screen.count({ where: { deletedAt: null } }),
			this.prisma.simCard.count({ where: { deletedAt: null } }),
			this.prisma.creative.count({
				where: { deletedAt: null, status: 'PENDING_REVIEW' },
			}),
			this.prisma.auditLog.count({
				where: { createdAt: { gte: since7 } },
			}),
			this.prisma.creative.groupBy({
				by: ['status'],
				where: { deletedAt: null },
				_count: { _all: true },
			}),
			this.prisma.auditLog.findMany({
				orderBy: { createdAt: 'desc' },
				take: 8,
				include: {
					actor: { select: { name: true, email: true } },
					organization: { select: { name: true } },
				},
			}),
			this.prisma.$queryRaw<
				Array<{ day: Date; total: bigint }>
			>(Prisma.sql`
				SELECT date_trunc('day', "createdAt" AT TIME ZONE 'Africa/Luanda')::date as day,
				       count(*)::bigint as total
				FROM "AuditLog"
				WHERE "createdAt" >= ${since}
				GROUP BY 1
				ORDER BY 1
			`),
		]);

		const kpis: Kpi[] = [
			{ label: 'Utilizadores', value: users },
			{ label: 'Organizações', value: orgs },
			{ label: 'Viaturas', value: vehicles },
			{ label: 'Ecrãs', value: screens },
			{ label: 'SIM cards', value: simCards },
			{
				label: 'Criativos pendentes',
				value: creativesPending,
				hint: 'A aguardar revisão',
			},
			{ label: 'Eventos (7 dias)', value: audit7d, hint: 'Auditoria' },
		];
		return {
			kpis,
			series: {
				auditByDay: fillSeries(seriesRows as any, query.days, [
					'total',
				]),
			},
			tables: {
				creativesByStatus: creativesByStatus.map((r) => ({
					status: r.status,
					total: r._count._all,
				})),
			},
			recent: {
				audit: recentAudit.map((a) => ({
					id: a.id,
					action: a.action,
					targetType: a.targetType,
					createdAt: a.createdAt,
					actor: a.actor?.name ?? a.actor?.email ?? 'Sistema',
					organization: a.organization?.name ?? null,
				})),
			},
		};
	}

	async fleet(query: DashboardQuery) {
		const since = dayStart(query.days);
		const staleBefore = new Date(Date.now() - 15 * 60 * 1000);
		const expiringBefore = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
		const [
			vehiclesByStatus,
			screensByStatus,
			simsByStatus,
			expiringSims,
			staleScreens,
			vehiclesNoScreen,
			seriesRows,
			recentVehicles,
		] = await Promise.all([
			this.prisma.vehicle.groupBy({
				by: ['status'],
				where: { deletedAt: null },
				_count: { _all: true },
			}),
			this.prisma.screen.groupBy({
				by: ['status'],
				where: { deletedAt: null },
				_count: { _all: true },
			}),
			this.prisma.simCard.groupBy({
				by: ['status'],
				where: { deletedAt: null },
				_count: { _all: true },
			}),
			this.prisma.simCard.count({
				where: {
					deletedAt: null,
					planExpiresAt: { lte: expiringBefore, gte: new Date() },
				},
			}),
			this.prisma.screen.count({
				where: {
					deletedAt: null,
					status: 'ONLINE',
					OR: [
						{ lastHeartbeatAt: { lt: staleBefore } },
						{ lastHeartbeatAt: null },
					],
				},
			}),
			this.prisma.vehicle.count({
				where: { deletedAt: null, screen: { is: null } },
			}),
			this.prisma.$queryRaw<
				Array<{ day: Date; online: bigint; impressions: bigint }>
			>(
				Prisma.sql`
						SELECT "day"::date as day,
						       coalesce(sum("onlineMinutes"),0)::bigint as online,
						       coalesce(sum("impressionsCount"),0)::bigint as impressions
						FROM "VehicleDailyMetric"
						WHERE "day" >= ${since}::date
						GROUP BY 1 ORDER BY 1
					`,
			),
			this.prisma.vehicle.findMany({
				where: { deletedAt: null },
				orderBy: { updatedAt: 'desc' },
				take: 8,
				select: {
					id: true,
					licensePlate: true,
					fleetCode: true,
					status: true,
					updatedAt: true,
					screen: { select: { status: true, deviceCode: true } },
				},
			}),
		]);

		const totalVehicles = vehiclesByStatus.reduce(
			(s, r) => s + r._count._all,
			0,
		);
		const totalScreens = screensByStatus.reduce(
			(s, r) => s + r._count._all,
			0,
		);
		const onlineScreens =
			screensByStatus.find((r) => r.status === 'ONLINE')?._count._all ??
			0;
		return {
			kpis: [
				{ label: 'Viaturas', value: totalVehicles },
				{ label: 'Ecrãs', value: totalScreens },
				{ label: 'Ecrãs online', value: onlineScreens },
				{
					label: 'Sem heartbeat recente',
					value: staleScreens,
					hint: '> 15 min',
				},
				{ label: 'Viaturas sem ecrã', value: vehiclesNoScreen },
				{ label: 'SIMs a expirar (30d)', value: expiringSims },
			],
			series: {
				operationsByDay: fillSeries(seriesRows as any, query.days, [
					'online',
					'impressions',
				]),
			},
			tables: {
				vehiclesByStatus: vehiclesByStatus.map((r) => ({
					status: r.status,
					total: r._count._all,
				})),
				screensByStatus: screensByStatus.map((r) => ({
					status: r.status,
					total: r._count._all,
				})),
				simsByStatus: simsByStatus.map((r) => ({
					status: r.status,
					total: r._count._all,
				})),
			},
			recent: { vehicles: recentVehicles },
		};
	}

	async moderation(query: DashboardQuery) {
		const since = dayStart(query.days);
		const [byStatus, pendingOldest, reviews7d, seriesRows] =
			await Promise.all([
				this.prisma.creative.groupBy({
					by: ['status'],
					where: { deletedAt: null },
					_count: { _all: true },
				}),
				this.prisma.creative.findMany({
					where: { deletedAt: null, status: 'PENDING_REVIEW' },
					orderBy: { createdAt: 'asc' },
					take: 8,
					select: {
						id: true,
						name: true,
						createdAt: true,
						organization: { select: { name: true } },
					},
				}),
				this.prisma.creative.count({
					where: { reviewedAt: { gte: dayStart(7) } },
				}),
				this.prisma.$queryRaw<
					Array<{ day: Date; submitted: bigint; reviewed: bigint }>
				>(
					Prisma.sql`
					SELECT d.day::date as day,
					       coalesce(s.submitted,0)::bigint as submitted,
					       coalesce(r.reviewed,0)::bigint as reviewed
					FROM generate_series(${since}::date, (now() AT TIME ZONE 'Africa/Luanda')::date, interval '1 day') d(day)
					LEFT JOIN (
						SELECT date_trunc('day', "createdAt" AT TIME ZONE 'Africa/Luanda')::date as day, count(*) submitted
						FROM "Creative" WHERE "createdAt" >= ${since} AND "deletedAt" IS NULL GROUP BY 1
					) s ON s.day = d.day
					LEFT JOIN (
						SELECT date_trunc('day', "reviewedAt" AT TIME ZONE 'Africa/Luanda')::date as day, count(*) reviewed
						FROM "Creative" WHERE "reviewedAt" >= ${since} AND "deletedAt" IS NULL GROUP BY 1
					) r ON r.day = d.day
					ORDER BY 1
				`,
				),
			]);
		const totalPending =
			byStatus.find((r) => r.status === 'PENDING_REVIEW')?._count._all ??
			0;
		return {
			kpis: [
				{
					label: 'Pendentes',
					value: totalPending,
					hint: 'A aguardar decisão',
				},
				{ label: 'Revistos (7 dias)', value: reviews7d },
				{
					label: 'Total de criativos',
					value: byStatus.reduce((s, r) => s + r._count._all, 0),
				},
			],
			series: {
				reviewByDay: fillSeries(seriesRows as any, query.days, [
					'submitted',
					'reviewed',
				]),
			},
			tables: {
				byStatus: byStatus.map((r) => ({
					status: r.status,
					total: r._count._all,
				})),
			},
			recent: { pending: pendingOldest },
		};
	}

	async finance(query: DashboardQuery) {
		const since = dayStart(query.days);
		const [
			invoicesByStatus,
			proofsByStatus,
			payoutsByStatus,
			invoiceSum,
			payoutSum,
			recentInvoices,
		] = await Promise.all([
			this.prisma.invoice.groupBy({
				by: ['status'],
				where: { deletedAt: null },
				_count: { _all: true },
				_sum: { amountCents: true },
			}),
			this.prisma.paymentProof.groupBy({
				by: ['status'],
				where: { deletedAt: null },
				_count: { _all: true },
			}),
			this.prisma.payout.groupBy({
				by: ['status'],
				where: { deletedAt: null },
				_count: { _all: true },
				_sum: { amountCents: true },
			}),
			this.prisma.invoice.aggregate({
				where: { deletedAt: null },
				_sum: { amountCents: true },
				_count: { _all: true },
			}),
			this.prisma.payout.aggregate({
				where: { deletedAt: null },
				_sum: { amountCents: true },
				_count: { _all: true },
			}),
			this.prisma.invoice.findMany({
				where: { deletedAt: null },
				orderBy: { createdAt: 'desc' },
				take: 8,
				select: {
					id: true,
					number: true,
					status: true,
					amountCents: true,
					currency: true,
					createdAt: true,
					organization: { select: { name: true } },
				},
			}),
		]);
		const overdue = await this.prisma.invoice.count({
			where: { deletedAt: null, status: 'OVERDUE' },
		});
		return {
			kpis: [
				{ label: 'Faturas', value: invoiceSum._count._all },
				{
					label: 'Valor faturado (cêntimos)',
					value: invoiceSum._sum.amountCents ?? 0,
					hint: 'AOA',
				},
				{ label: 'Faturas vencidas', value: overdue },
				{
					label: 'Comprovativos',
					value: proofsByStatus.reduce(
						(s, r) => s + r._count._all,
						0,
					),
				},
				{ label: 'Repasses', value: payoutSum._count._all },
				{
					label: 'Valor repasses (cêntimos)',
					value: payoutSum._sum.amountCents ?? 0,
					hint: 'AOA',
				},
			],
			series: { invoiceByDay: [] as SeriesPoint[] },
			tables: {
				invoicesByStatus: invoicesByStatus.map((r) => ({
					status: r.status,
					total: r._count._all,
					amountCents: r._sum.amountCents ?? 0,
				})),
				proofsByStatus: proofsByStatus.map((r) => ({
					status: r.status,
					total: r._count._all,
				})),
				payoutsByStatus: payoutsByStatus.map((r) => ({
					status: r.status,
					total: r._count._all,
					amountCents: r._sum.amountCents ?? 0,
				})),
			},
			recent: { invoices: recentInvoices },
			meta: { since: since.toISOString() },
		};
	}

	async advertiser(session: UserSession, query: DashboardQuery) {
		const org = await this.requireOrg(
			session,
			'ADVERTISER',
			query.organizationId,
		);
		const since = dayStart(query.days);
		const [
			creativeByStatus,
			campaigns,
			impressions30d,
			recentCreatives,
			seriesRows,
		] = await Promise.all([
			this.prisma.creative.groupBy({
				by: ['status'],
				where: { organizationId: org.id, deletedAt: null },
				_count: { _all: true },
			}),
			this.prisma.campaign.groupBy({
				by: ['status'],
				where: { organizationId: org.id, deletedAt: null },
				_count: { _all: true },
			}),
			this.prisma.impressionEvent.count({
				where: {
					campaign: { organizationId: org.id },
					recordedAt: { gte: since },
				},
			}),
			this.prisma.creative.findMany({
				where: { organizationId: org.id, deletedAt: null },
				orderBy: { createdAt: 'desc' },
				take: 8,
				select: {
					id: true,
					name: true,
					status: true,
					type: true,
					createdAt: true,
				},
			}),
			this.prisma.$queryRaw<
				Array<{ day: Date; impressions: bigint }>
			>(Prisma.sql`
				SELECT date_trunc('day', i."recordedAt" AT TIME ZONE 'Africa/Luanda')::date as day, count(*)::bigint as impressions
				FROM "ImpressionEvent" i JOIN "Campaign" c ON c.id = i."campaignId"
				WHERE c."organizationId" = ${org.id}::uuid AND i."recordedAt" >= ${since}
				GROUP BY 1 ORDER BY 1
			`),
		]);
		return {
			organization: org,
			kpis: [
				{
					label: 'Criativos',
					value: creativeByStatus.reduce(
						(s, r) => s + r._count._all,
						0,
					),
				},
				{
					label: 'Campanhas',
					value: campaigns.reduce((s, r) => s + r._count._all, 0),
				},
				{ label: 'Impressões (período)', value: impressions30d },
			],
			series: {
				impressionsByDay: fillSeries(seriesRows as any, query.days, [
					'impressions',
				]),
			},
			tables: {
				creativeByStatus: creativeByStatus.map((r) => ({
					status: r.status,
					total: r._count._all,
				})),
				campaignsByStatus: campaigns.map((r) => ({
					status: r.status,
					total: r._count._all,
				})),
			},
			recent: { creatives: recentCreatives },
		};
	}

	async partner(session: UserSession, query: DashboardQuery) {
		const org = await this.requireOrg(
			session,
			'FLEET_PARTNER',
			query.organizationId,
		);
		const since = dayStart(query.days);
		const whereVehicle = { deletedAt: null, organizationId: org.id };
		const [
			vehiclesByStatus,
			screensByStatus,
			impressions30d,
			metrics,
			recentVehicles,
			seriesRows,
		] = await Promise.all([
			this.prisma.vehicle.groupBy({
				by: ['status'],
				where: whereVehicle,
				_count: { _all: true },
			}),
			this.prisma.screen.groupBy({
				by: ['status'],
				where: { deletedAt: null, vehicle: { organizationId: org.id } },
				_count: { _all: true },
			}),
			this.prisma.impressionEvent.count({
				where: {
					vehicle: { organizationId: org.id },
					recordedAt: { gte: since },
				},
			}),
			this.prisma.vehicleDailyMetric.aggregate({
				where: {
					vehicle: { organizationId: org.id },
					day: { gte: since },
				},
				_sum: {
					onlineMinutes: true,
					impressionsCount: true,
					activeScreenMinutes: true,
				},
			}),
			this.prisma.vehicle.findMany({
				where: whereVehicle,
				orderBy: { updatedAt: 'desc' },
				take: 8,
				select: {
					id: true,
					licensePlate: true,
					fleetCode: true,
					status: true,
					screen: { select: { status: true } },
				},
			}),
			this.prisma.$queryRaw<
				Array<{ day: Date; impressions: bigint }>
			>(Prisma.sql`
				SELECT date_trunc('day', i."recordedAt" AT TIME ZONE 'Africa/Luanda')::date as day, count(*)::bigint as impressions
				FROM "ImpressionEvent" i JOIN "Vehicle" v ON v.id = i."vehicleId"
				WHERE v."organizationId" = ${org.id}::uuid AND i."recordedAt" >= ${since}
				GROUP BY 1 ORDER BY 1
			`),
		]);
		return {
			organization: org,
			kpis: [
				{
					label: 'Viaturas',
					value: vehiclesByStatus.reduce(
						(s, r) => s + r._count._all,
						0,
					),
				},
				{
					label: 'Ecrãs online',
					value:
						screensByStatus.find((r) => r.status === 'ONLINE')
							?._count._all ?? 0,
				},
				{ label: 'Impressões (período)', value: impressions30d },
				{
					label: 'Minutos online (período)',
					value: metrics._sum.onlineMinutes ?? 0,
				},
			],
			series: {
				impressionsByDay: fillSeries(seriesRows as never, query.days, [
					'impressions',
				]),
			},
			tables: {
				vehiclesByStatus: vehiclesByStatus.map((r) => ({
					status: r.status,
					total: r._count._all,
				})),
				screensByStatus: screensByStatus.map((r) => ({
					status: r.status,
					total: r._count._all,
				})),
			},
			recent: { vehicles: recentVehicles },
		};
	}
}
