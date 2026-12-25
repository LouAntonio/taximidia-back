import { LUANDA_TIME_ZONE, luandaIsoTimestamp } from './time.js';

describe('Luanda timezone', () => {
	it('usa Africa/Luanda', () => {
		expect(LUANDA_TIME_ZONE).toBe('Africa/Luanda');
	});

	it('formata UTC em +01:00 sem DST', () => {
		expect(luandaIsoTimestamp(new Date('2026-01-15T12:34:56.000Z'))).toBe(
			'2026-01-15T13:34:56+01:00',
		);
		expect(luandaIsoTimestamp(new Date('2026-07-15T12:34:56.000Z'))).toBe(
			'2026-07-15T13:34:56+01:00',
		);
	});

	it('passa de dia à meia-noite de Luanda', () => {
		expect(luandaIsoTimestamp(new Date('2026-12-25T23:30:00.000Z'))).toBe(
			'2026-12-26T00:30:00+01:00',
		);
	});
});
