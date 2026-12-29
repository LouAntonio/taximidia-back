/**
 * Registo das definições editáveis no painel admin.
 *
 * Apenas valores operacionais não secretos. Segredos e infra (URL da BD,
 * chaves R2/Google, BETTER_AUTH_SECRET, …) vivem no env, nunca na BD nem
 * na UI. Cada chave editável tem um fallback de env com o mesmo significado.
 */
export interface SettingDefinition {
	key: string;
	label: string;
	description: string;
	group: string;
	envName: string;
	min: number;
	max: number;
	defaultValue: number;
}

export const SETTING_GROUPS = {
	MEDIA: 'Media e limpeza',
	MAINTENANCE: 'Manutenção e retenções',
} as const;

export const SETTING_DEFINITIONS: SettingDefinition[] = [
	{
		key: 'media.pendingTtlHours',
		label: 'Uploads pendentes (horas)',
		description:
			'Tempo até uploads nunca confirmados serem limpos automaticamente.',
		group: SETTING_GROUPS.MEDIA,
		envName: 'MEDIA_PENDING_TTL_HOURS',
		min: 1,
		max: 8760,
		defaultValue: 24,
	},
	{
		key: 'media.processingStaleMinutes',
		label: 'Processamento parado (minutos)',
		description:
			'Tempo sem progresso para re-enfileirar ou marcar como falhado um processamento.',
		group: SETTING_GROUPS.MEDIA,
		envName: 'MEDIA_PROCESSING_STALE_MINUTES',
		min: 1,
		max: 10080,
		defaultValue: 30,
	},
	{
		key: 'media.failedRawTtlDays',
		label: 'Raw de falhados (dias)',
		description:
			'Dias até apagar o ficheiro original de criativos cujo processamento falhou.',
		group: SETTING_GROUPS.MEDIA,
		envName: 'MEDIA_FAILED_RAW_TTL_DAYS',
		min: 1,
		max: 3650,
		defaultValue: 7,
	},
	{
		key: 'media.rawRetentionDays',
		label: 'Raw de prontos (dias)',
		description:
			'Dias de retenção do ficheiro original depois do criativo estar pronto.',
		group: SETTING_GROUPS.MEDIA,
		envName: 'MEDIA_RAW_RETENTION_DAYS',
		min: 1,
		max: 3650,
		defaultValue: 15,
	},
	{
		key: 'media.deletedRetentionDays',
		label: 'Tombstones (dias)',
		description:
			'Dias até purgar fisicamente criativos removidos sem campanhas.',
		group: SETTING_GROUPS.MEDIA,
		envName: 'MEDIA_DELETED_RETENTION_DAYS',
		min: 1,
		max: 3650,
		defaultValue: 30,
	},
	{
		key: 'media.orphanGraceHours',
		label: 'Órfãos R2 (horas de graça)',
		description:
			'Idade mínima de objectos órfãos no R2 antes de serem apagados.',
		group: SETTING_GROUPS.MEDIA,
		envName: 'MEDIA_ORPHAN_GRACE_HOURS',
		min: 1,
		max: 8760,
		defaultValue: 24,
	},
	{
		key: 'maintenance.notificationReadRetentionDays',
		label: 'Notificações lidas (dias)',
		description:
			'Dias de retenção das notificações já lidas antes da limpeza diária.',
		group: SETTING_GROUPS.MAINTENANCE,
		envName: 'NOTIFICATION_READ_RETENTION_DAYS',
		min: 1,
		max: 3650,
		defaultValue: 90,
	},
	{
		key: 'maintenance.notificationUnreadRetentionDays',
		label: 'Notificações não lidas (dias)',
		description:
			'Dias de retenção das notificações não lidas antes da limpeza diária.',
		group: SETTING_GROUPS.MAINTENANCE,
		envName: 'NOTIFICATION_UNREAD_RETENTION_DAYS',
		min: 1,
		max: 3650,
		defaultValue: 180,
	},
	{
		key: 'tracking.gpsRetentionDays',
		label: 'Retenção de posições GPS (dias)',
		description:
			'Dias de retenção do histórico de posições GPS das viaturas (trajetos).',
		group: SETTING_GROUPS.MAINTENANCE,
		envName: 'GPS_POSITION_RETENTION_DAYS',
		min: 1,
		max: 3650,
		defaultValue: 90,
	},
];

export const SETTING_DEFINITION_BY_KEY = new Map(
	SETTING_DEFINITIONS.map((definition) => [definition.key, definition]),
);
