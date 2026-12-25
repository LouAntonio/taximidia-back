/** Timezone oficial de todo o projecto (API, PostgreSQL, Redis, Caddy, crons e logs). */
export const LUANDA_TIME_ZONE = 'Africa/Luanda';

const luandaFormatter = new Intl.DateTimeFormat('sv-SE', {
	timeZone: LUANDA_TIME_ZONE,
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	second: '2-digit',
	hourCycle: 'h23',
});

/** Timestamp ISO-8601 no horário local de Luanda (UTC+1, sem DST), ex.: 2026-12-25T12:34:56+01:00. */
export function luandaIsoTimestamp(date: Date = new Date()): string {
	const parts = luandaFormatter.formatToParts(date);
	const value = (type: Intl.DateTimeFormatPartTypes) =>
		parts.find((part) => part.type === type)?.value ?? '00';
	return `${value('year')}-${value('month')}-${value('day')}T${value('hour')}:${value('minute')}:${value('second')}+01:00`;
}
