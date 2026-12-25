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

async function main() {
	const passwordHash = await hashPassword(DEV_PASSWORD);

	const [admin, moderator, fleetManager, finance, advertiser, fleetOwner] =
		await Promise.all([
			upsertUser(
				'admin@taximidia.pt',
				'Admin TaxiMidia',
				'ADMIN',
				passwordHash,
			),
			upsertUser(
				'moderador@taximidia.pt',
				'Moderador',
				'MODERATOR',
				passwordHash,
			),
			upsertUser(
				'frota@taximidia.pt',
				'Gestor de Frota',
				'FLEET_MANAGER',
				passwordHash,
			),
			upsertUser(
				'financas@taximidia.pt',
				'Finanças',
				'FINANCE',
				passwordHash,
			),
			upsertUser(
				'anunciante@exemplo.pt',
				'Anunciante Demo',
				'USER',
				passwordHash,
			),
			upsertUser(
				'cooperativa@exemplo.pt',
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
		where: { slug: 'cooperativa-lisboa' },
		update: { name: 'Cooperativa Táxis Lisboa', type: 'FLEET_PARTNER' },
		create: {
			id: generateUuidV7(),
			name: 'Cooperativa Táxis Lisboa',
			slug: 'cooperativa-lisboa',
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

	const zoneRows = await prisma.$queryRaw<Array<{ id: string }>>`
		INSERT INTO "Zone" ("id", "name", "slug", "type", "city", "boundary", "createdAt", "updatedAt")
		VALUES (
			${generateUuidV7()}::uuid,
			'Centro de Lisboa',
			'centro-lisboa',
			'CITY'::"ZoneType",
			'Lisboa',
			ST_SetSRID(ST_MakeEnvelope(-9.16, 38.70, -9.12, 38.73, 4326), 4326),
			NOW(),
			NOW()
		)
		ON CONFLICT ("slug") DO UPDATE SET "name" = EXCLUDED."name"
		RETURNING "id"
	`;
	const zoneId = zoneRows[0]?.id;

	const simCard = await prisma.simCard.upsert({
		where: { iccid: '8935010000000000001' },
		update: { status: 'ASSIGNED', organizationId: fleetOrg.id },
		create: {
			id: generateUuidV7(),
			iccid: '8935010000000000001',
			carrier: 'MEO',
			status: 'ASSIGNED',
			organizationId: fleetOrg.id,
		},
	});

	const vehicle = await prisma.vehicle.upsert({
		where: { licensePlate: 'AA-00-AA' },
		update: {
			latitude: 38.7223,
			longitude: -9.1393,
			organizationId: fleetOrg.id,
			simCardId: simCard.id,
		},
		create: {
			id: generateUuidV7(),
			licensePlate: 'AA-00-AA',
			status: 'ACTIVE',
			organizationId: fleetOrg.id,
			simCardId: simCard.id,
			latitude: 38.7223,
			longitude: -9.1393,
			lastSeenAt: new Date(),
		},
	});

	await prisma.screen.upsert({
		where: { vehicleId: vehicle.id },
		update: { status: 'ONLINE', lastHeartbeatAt: new Date() },
		create: {
			id: generateUuidV7(),
			deviceCode: 'HUIDU-DEMO-001',
			model: 'Huidu HD-D6',
			status: 'ONLINE',
			vehicleId: vehicle.id,
			lastHeartbeatAt: new Date(),
		},
	});

	const creative = await prisma.creative.upsert({
		where: { storageKey: 'seed/creative-01.mp4' },
		update: { status: 'PENDING_REVIEW' },
		create: {
			id: generateUuidV7(),
			organizationId: advertiserOrg.id,
			name: 'Criativo Demo',
			type: 'VIDEO',
			mimeType: 'video/mp4',
			storageKey: 'seed/creative-01.mp4',
			durationSeconds: 15,
			status: 'PENDING_REVIEW',
			createdById: advertiser.id,
		},
	});

	await prisma.campaign.upsert({
		where: {
			organizationId_name: {
				organizationId: advertiserOrg.id,
				name: 'Campanha Demo Lisboa',
			},
		},
		update: { status: 'PENDING_REVIEW' },
		create: {
			id: generateUuidV7(),
			organizationId: advertiserOrg.id,
			name: 'Campanha Demo Lisboa',
			status: 'PENDING_REVIEW',
			startAt: new Date(),
			endAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
			budgetCents: 150000,
			createdById: advertiser.id,
			creatives: { create: [{ creativeId: creative.id }] },
			...(zoneId ? { zones: { create: [{ zoneId }] } } : {}),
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
