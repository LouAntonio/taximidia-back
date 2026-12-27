import { parseUserAgent } from './user-agent.js';

describe('parseUserAgent', () => {
	it('deve retornar Unknown para userAgent nulo/undefined', () => {
		expect(parseUserAgent(null)).toEqual({
			browser: 'Unknown',
			os: 'Unknown',
			device: 'Unknown',
		});
		expect(parseUserAgent(undefined)).toEqual({
			browser: 'Unknown',
			os: 'Unknown',
			device: 'Unknown',
		});
		expect(parseUserAgent('')).toEqual({
			browser: 'Unknown',
			os: 'Unknown',
			device: 'Unknown',
		});
	});

	it('deve parser Edge corretamente', () => {
		const result = parseUserAgent(
			'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Edg/120.0.0.0 Safari/537.36',
		);
		expect(result.browser).toBe('Edge');
		expect(result.os).toBe('Windows');
		expect(result.device).toBe('Desktop');
	});

	it('deve parser Chrome corretamente', () => {
		const result = parseUserAgent(
			'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
		);
		expect(result.browser).toBe('Chrome');
		expect(result.os).toBe('Windows');
		expect(result.device).toBe('Desktop');
	});

	it('deve parser Firefox corretamente', () => {
		const result = parseUserAgent(
			'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0',
		);
		expect(result.browser).toBe('Firefox');
		expect(result.os).toBe('Windows');
		expect(result.device).toBe('Desktop');
	});

	it('deve parser Safari corretamente', () => {
		const result = parseUserAgent(
			'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
		);
		expect(result.browser).toBe('Safari');
		expect(result.os).toBe('iOS');
		expect(result.device).toBe('Mobile');
	});

	it('deve parser Android corretamente', () => {
		const result = parseUserAgent(
			'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
		);
		expect(result.browser).toBe('Chrome');
		expect(result.os).toBe('Android');
		expect(result.device).toBe('Mobile');
	});

	it('deve parser Tablet Android corretamente', () => {
		const result = parseUserAgent(
			'Mozilla/5.0 (Linux; Android 14; Pixel Tab) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
		);
		expect(result.browser).toBe('Chrome');
		expect(result.os).toBe('Android');
		expect(result.device).toBe('Tablet');
	});

	it('deve parser iOS Tablet corretamente', () => {
		const result = parseUserAgent(
			'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
		);
		expect(result.browser).toBe('Safari');
		expect(result.os).toBe('iOS');
		expect(result.device).toBe('Tablet');
	});

	it('deve parser desconhecido corretamente', () => {
		const result = parseUserAgent('SomeRandomBrowser/1.0');
		expect(result.browser).toBe('Unknown');
		expect(result.os).toBe('Unknown');
		expect(result.device).toBe('Unknown');
	});
});
