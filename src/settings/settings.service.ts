import {
	BadRequestException,
	ForbiddenException,
	Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { verifyPassword } from 'better-auth/crypto';
import { AuditService } from '../audit/audit.service.js';
import type { Env } from '../config/env.validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
	SETTING_DEFINITION_BY_KEY,
	SETTING_DEFINITIONS,
} from './settings.registry.js';
import type { SettingEntryInput } from './settings.schemas.js';

const SESSION_FRESH_AGE_MS = 15 * 60 * 1000;

@Injectable()
export class SettingsService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly config: ConfigService<Env, true>,
		private readonly audit: AuditService,
	) {}

	private envValue(envName: string, fallback: number): number {
		const raw = this.config.get(envName as keyof Env, {
			infer: true,
		}) as unknown;
		const parsed =
			typeof raw === 'number' ? raw : Number.parseInt(String(raw), 10);
		return Number.isInteger(parsed) ? parsed : fallback;
	}

	async list() {
		const rows = await this.prisma.platformSetting.findMany();
		const byKey = new Map(rows.map((row) => [row.key, row]));
		return SETTING_DEFINITIONS.map((definition) => {
			const row = byKey.get(definition.key);
			const dbValue =
				typeof row?.value === 'number' && Number.isInteger(row.value)
					? row.value
					: null;
			return {
				key: definition.key,
				label: definition.label,
				description: definition.description,
				group: definition.group,
				min: definition.min,
				max: definition.max,
				envName: definition.envName,
				value:
					dbValue ??
					this.envValue(definition.envName, definition.defaultValue),
				source:
					dbValue != null ? ('database' as const) : ('env' as const),
				updatedAt: row?.updatedAt ?? null,
				updatedById: row?.updatedById ?? null,
			};
		});
	}

	/** Valor efectivo de uma definição: BD quando existe, senão o fallback do chamador (env). */
	async getInt(key: string, fallback: number): Promise<number> {
		const row = await this.prisma.platformSetting
			?.findUnique({ where: { key }, select: { value: true } })
			?.catch(() => null);
		const value = row?.value;
		return typeof value === 'number' && Number.isInteger(value)
			? value
			: fallback;
	}

	private isSessionFresh(sessionCreatedAt: Date | string): boolean {
		const createdAt = new Date(sessionCreatedAt).getTime();
		return Date.now() - createdAt < SESSION_FRESH_AGE_MS;
	}

	private async requireStepUp(
		userId: string,
		sessionCreatedAt: Date | string,
		currentPassword?: string,
	): Promise<void> {
		if (this.isSessionFresh(sessionCreatedAt)) return;
		const account = await this.prisma.account.findFirst({
			where: { userId, providerId: 'credential' },
			select: { password: true },
		});
		if (currentPassword) {
			if (!account?.password) {
				throw new BadRequestException(
					'Esta conta não tem senha local; reautentica-te para continuar',
				);
			}
			const valid = await verifyPassword({
				hash: account.password,
				password: currentPassword,
			});
			if (!valid) {
				throw new ForbiddenException('Senha actual incorrecta');
			}
			return;
		}
		throw new ForbiddenException({
			message:
				'Step-up necessário: confirma a senha actual ou reautentica-te recentemente',
			code: 'STEP_UP_REQUIRED',
		});
	}

	async update(
		actorUserId: string,
		sessionCreatedAt: Date | string,
		currentPassword: string | undefined,
		entries: SettingEntryInput[],
	) {
		for (const entry of entries) {
			const definition = SETTING_DEFINITION_BY_KEY.get(entry.key);
			if (!definition) {
				throw new BadRequestException(
					`Definição desconhecida: ${entry.key}`,
				);
			}
			if (entry.value < definition.min || entry.value > definition.max) {
				throw new BadRequestException(
					`${definition.label} deve estar entre ${definition.min} e ${definition.max}`,
				);
			}
		}

		await this.requireStepUp(
			actorUserId,
			sessionCreatedAt,
			currentPassword,
		);

		const previous = new Map(
			(await this.list()).map((item) => [item.key, item.value]),
		);

		await this.prisma.$transaction(
			entries.map((entry) =>
				this.prisma.platformSetting.upsert({
					where: { key: entry.key },
					create: {
						key: entry.key,
						value: entry.value,
						updatedById: actorUserId,
					},
					update: { value: entry.value, updatedById: actorUserId },
				}),
			),
		);

		await this.audit
			.record({
				actorUserId,
				action: 'settings.updated',
				targetType: 'PlatformSetting',
				targetId: 'platform',
				metadata: {
					changes: entries.map((entry) => ({
						key: entry.key,
						previousValue: previous.get(entry.key) ?? null,
						value: entry.value,
					})),
				},
			})
			.catch(() => undefined);

		return this.list();
	}
}
