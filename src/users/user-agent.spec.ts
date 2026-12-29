import { parseUserAgent } from './user-agent.js';

describe('parseUserAgent', () => {
	it('deve retornar desconhecido para userAgent nulo/undefined', () => {
		const expected = {
			browser: 'Desconhecido',
			os: 'Desconhecido',
			device: 'Unknown',
			label: 'Dispositivo desconhecido',
		};
		expect(parseUserAgent(null)).toEqual(expected);
		expect(parseUserAgent(undefined)).toEqual(expected);
		expect(parseUserAgent('')).toEqual(expected);
	});

	it('deve parser Edge corretamente', () => {
		const result = parseUserAgent(
			'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Edg/120.0.0.0 Safari/537.36',
		);
		expect(result.browser).toBe('Edge');
		expect(result.os).toBe('Windows');
		expect(result.device).toBe('Desktop');
		expect(result.label).toContain('Edge');
		expect(result.label).toContain('Windows');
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

	it('deve parser Safari iPhone corretamente (mobile)', () => {
		const result = parseUserAgent(
			'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
		);
		expect(result.browser).toBe('Safari');
		expect(result.os).toBe('iOS');
		expect(result.device).toBe('Mobile');
		expect(result.label).toContain('Telemóvel');
	});

	it('deve parser Android mobile corretamente', () => {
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

	it('deve parser iOS iPad corretamente', () => {
		const result = parseUserAgent(
			'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
		);
		expect(result.browser).toBe('Safari');
		expect(result.os).toBe('iOS');
		expect(result.device).toBe('Tablet');
	});

	it('deve parser desconhecido corretamente', () => {
		const result = parseUserAgent('SomeRandomBrowser/1.0');
		expect(result.browser).toBe('Navegador');
		expect(result.os).toBe('Sistema desconhecido');
		expect(result.device).toBe('Unknown');
	});
});
