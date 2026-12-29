import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { hashPassword } from 'better-auth/crypto';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { generateUuidV7 } from '../src/common/ids.js';

const databaseUrl = process.env['DATABASE_URL'];
if (!databaseUrl) {
	throw new Error('DATABASE_URL is not set');
}

const prisma = new PrismaClient({
	adapter: new PrismaPg({ connectionString: databaseUrl }),
});

const DEV_PASSWORD = 'Taximidia@2026';

async function upsertUser(
	email: string,
	name: string,
	role: 'ADMIN' | 'MODERATOR' | 'FLEET_MANAGER' | 'FINANCE' | 'USER',
	password: string,
) {
	const user = await prisma.user.upsert({
		where: { email },
		update: { name, role },
		create: {
			id: generateUuidV7(),
			email,
			name,
			emailVerified: true,
			role,
		},
	});

	await prisma.account.upsert({
		where: {
			providerId_accountId: {
				providerId: 'credential',
				accountId: user.id,
			},
		},
		update: { password },
		create: {
			id: generateUuidV7(),
			providerId: 'credential',
			accountId: user.id,
			userId: user.id,
			password,
		},
	});

	return user;
}

async function upsertZone(
	name: string,
	slug: string,
	colorHex: string,
	dailyPriceCents: number,
	envelope: [number, number, number, number],
) {
	const rows = await prisma.$queryRaw<Array<{ id: string }>>`
		INSERT INTO "Zone" (
			"id", "name", "slug", "type", "city", "colorHex", "dailyPriceCents",
			"boundary", "createdAt", "updatedAt"
		)
		VALUES (
			${generateUuidV7()}::uuid,
			${name},
			${slug},
			'CITY'::"ZoneType",
			'Luanda',
			${colorHex},
			${dailyPriceCents},
			ST_SetSRID(ST_MakeEnvelope(${envelope[0]}, ${envelope[1]}, ${envelope[2]}, ${envelope[3]}, 4326), 4326),
			NOW(),
			NOW()
		)
		ON CONFLICT ("slug") DO UPDATE
			SET "name" = EXCLUDED."name",
				"colorHex" = EXCLUDED."colorHex",
				"dailyPriceCents" = EXCLUDED."dailyPriceCents",
				"boundary" = EXCLUDED."boundary"
		RETURNING "id"
	`;
	return rows[0]?.id;
}

async function main() {
	const passwordHash = await hashPassword(DEV_PASSWORD);

	const [admin, moderator, fleetManager, finance, advertiser, fleetOwner] =
		await Promise.all([
			upsertUser(
				'admin@taximidia.ao',
				'Admin TaxiMidia',
				'ADMIN',
				passwordHash,
			),
			upsertUser(
				'moderador@taximidia.ao',
				'Moderador',
				'MODERATOR',
				passwordHash,
			),
			upsertUser(
				'frota@taximidia.ao',
				'Gestor de Frota',
				'FLEET_MANAGER',
				passwordHash,
			),
			upsertUser(
				'financas@taximidia.ao',
				'Finanças',
				'FINANCE',
				passwordHash,
			),
			upsertUser(
				'anunciante@exemplo.ao',
				'Anunciante Demo',
				'USER',
				passwordHash,
			),
			upsertUser(
				'cooperativa@exemplo.ao',
				'Cooperativa Demo',
				'USER',
				passwordHash,
			),
		]);

	const advertiserOrg = await prisma.organization.upsert({
		where: { slug: 'anunciante-demo' },
		update: { name: 'Anunciante Demo', type: 'ADVERTISER' },
		create: {
			id: generateUuidV7(),
			name: 'Anunciante Demo',
			slug: 'anunciante-demo',
			type: 'ADVERTISER',
		},
	});

	const fleetOrg = await prisma.organization.upsert({
		where: { slug: 'cooperativa-luanda' },
		update: { name: 'Cooperativa Táxis Luanda', type: 'FLEET_PARTNER' },
		create: {
			id: generateUuidV7(),
			name: 'Cooperativa Táxis Luanda',
			slug: 'cooperativa-luanda',
			type: 'FLEET_PARTNER',
		},
	});

	await prisma.member.upsert({
		where: {
			userId_organizationId: {
				userId: advertiser.id,
				organizationId: advertiserOrg.id,
			},
		},
		update: { role: 'owner' },
		create: {
			id: generateUuidV7(),
			userId: advertiser.id,
			organizationId: advertiserOrg.id,
			role: 'owner',
		},
	});

	await prisma.member.upsert({
		where: {
			userId_organizationId: {
				userId: fleetOwner.id,
				organizationId: fleetOrg.id,
			},
		},
		update: { role: 'owner' },
		create: {
			id: generateUuidV7(),
			userId: fleetOwner.id,
			organizationId: fleetOrg.id,
			role: 'owner',
		},
	});

	const baixaZoneId = await upsertZone(
		'Baixa de Luanda',
		'baixa-de-luanda',
		'#1B7F9E',
		450000,
		[13.21, -8.86, 13.26, -8.82],
	);
	const talatonaZoneId = await upsertZone(
		'Talatona',
		'talatona',
		'#E67E22',
		350000,
		[13.13, -8.95, 13.2, -8.89],
	);

	const simCard = await prisma.simCard.upsert({
		where: { iccid: '8935010000000000001' },
		update: {
			status: 'ASSIGNED',
			organizationId: fleetOrg.id,
			carrier: 'UNITEL',
		},
		create: {
			id: generateUuidV7(),
			iccid: '8935010000000000001',
			carrier: 'UNITEL',
			status: 'ASSIGNED',
			organizationId: fleetOrg.id,
		},
	});

	const vehicle = await prisma.vehicle.upsert({
		where: { licensePlate: 'LD-00-AA' },
		update: {
			latitude: -8.8383,
			longitude: 13.2344,
			organizationId: fleetOrg.id,
			fleetCode: 'TX-001',
			routeLabel: 'Baixa - Talatona',
		},
		create: {
			id: generateUuidV7(),
			licensePlate: 'LD-00-AA',
			fleetCode: 'TX-001',
			routeLabel: 'Baixa - Talatona',
			status: 'ACTIVE',
			organizationId: fleetOrg.id,
			latitude: -8.8383,
			longitude: 13.2344,
			lastSeenAt: new Date(),
		},
	});

	if (baixaZoneId) {
		await prisma.vehicleZone.upsert({
			where: {
				vehicleId_zoneId: {
					vehicleId: vehicle.id,
					zoneId: baixaZoneId,
				},
			},
			update: { isPrimary: true },
			create: {
				vehicleId: vehicle.id,
				zoneId: baixaZoneId,
				isPrimary: true,
			},
		});
	}

	await prisma.screen.upsert({
		where: { vehicleId: vehicle.id },
		update: {
			status: 'ONLINE',
			lastHeartbeatAt: new Date(),
			simCardId: simCard.id,
			hasGps: true,
		},
		create: {
			id: generateUuidV7(),
			deviceCode: 'HUIDU-DEMO-001',
			model: 'Huidu HD-D16',
			status: 'ONLINE',
			vehicleId: vehicle.id,
			simCardId: simCard.id,
			hasGps: true,
			lastHeartbeatAt: new Date(),
		},
	});

	const creative = await prisma.creative.upsert({
		where: { storageKey: 'seed/creative-01.mp4' },
		update: { status: 'PENDING_REVIEW' },
		create: {
			id: generateUuidV7(),
			organizationId: advertiserOrg.id,
			name: 'Criativo Demo Luanda',
			type: 'VIDEO',
			mimeType: 'video/mp4',
			storageKey: 'seed/creative-01.mp4',
			rawStorageKey: 'raw-uploads/seed/creative-01.mp4',
			readyStorageKey: 'ready-media/seed/creative-01.mp4',
			thumbnailKey: 'ready-media/seed/creative-01.jpg',
			fileMd5: 'd41d8cd98f00b204e9800998ecf8427e',
			fileSizeBytes: 2_000_000,
			width: 240,
			height: 80,
			processingStatus: 'READY',
			durationSeconds: 15,
			status: 'PENDING_REVIEW',
			createdById: advertiser.id,
		},
	});

	await prisma.campaign.upsert({
		where: {
			organizationId_name: {
				organizationId: advertiserOrg.id,
				name: 'Campanha Demo Luanda',
			},
		},
		update: { status: 'PENDING_REVIEW' },
		create: {
			id: generateUuidV7(),
			organizationId: advertiserOrg.id,
			name: 'Campanha Demo Luanda',
			status: 'PENDING_REVIEW',
			startAt: new Date(),
			endAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
			budgetCents: 15_000_000,
			currency: 'AOA',
			allowedDays: [0, 1, 2, 3, 4, 5, 6],
			timeWindows: [{ start: '07:00', end: '22:00' }],
			slotDurationSec: 30,
			createdById: advertiser.id,
			creatives: { create: [{ creativeId: creative.id }] },
			...(baixaZoneId
				? { zones: { create: [{ zoneId: baixaZoneId }] } }
				: {}),
			...(talatonaZoneId
				? { zones: { create: [{ zoneId: talatonaZoneId }] } }
				: {}),
		},
	});

	console.log('Seed concluído:', {
		users: [
			admin.email,
			moderator.email,
			fleetManager.email,
			finance.email,
		],
		organizations: [advertiserOrg.slug, fleetOrg.slug],
		zones: ['baixa-de-luanda', 'talatona'],
		password: DEV_PASSWORD,
	});
}

main()
	.catch((error) => {
		console.error(error);
		process.exitCode = 1;
	})
	.finally(async () => {
		await prisma.$disconnect();
	});
