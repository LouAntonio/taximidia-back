export interface ParsedUserAgent {
	browser: string;
	os: string;
	device: 'Desktop' | 'Mobile' | 'Tablet' | 'Unknown';
	label: string;
}

/** Parser mínimo e determinístico de User-Agents para etiquetas de dispositivo. */
export function parseUserAgent(
	userAgent: string | null | undefined,
): ParsedUserAgent {
	if (!userAgent) {
		return {
			browser: 'Desconhecido',
			os: 'Desconhecido',
			device: 'Unknown',
			label: 'Dispositivo desconhecido',
		};
	}
	const ua = userAgent;

	let browser = 'Navegador';
	if (/Edg\//.test(ua)) browser = 'Edge';
	else if (/OPR\/|Opera/.test(ua)) browser = 'Opera';
	else if (/YaBrowser\//.test(ua)) browser = 'Yandex';
	else if (/SamsungBrowser\//.test(ua)) browser = 'Samsung Internet';
	else if (/Chrome\//.test(ua) && !/Chromium\//.test(ua)) browser = 'Chrome';
	else if (/Firefox\//.test(ua)) browser = 'Firefox';
	else if (/Safari\//.test(ua) && !/Chrome\//.test(ua)) browser = 'Safari';

	let os = 'Sistema desconhecido';
	if (/Windows NT/.test(ua)) os = 'Windows';
	else if (/Android/.test(ua)) os = 'Android';
	else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
	else if (/Mac OS X|Macintosh/.test(ua)) os = 'macOS';
	else if (/CrOS/.test(ua)) os = 'ChromeOS';
	else if (/Linux/.test(ua)) os = 'Linux';

	let device: ParsedUserAgent['device'] = 'Desktop';
	if (/iPad/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) {
		device = 'Tablet';
	} else if (/Mobile|iPhone|iPod|Android.*Mobile/.test(ua)) {
		device = 'Mobile';
	} else if (!/Windows|Macintosh|Linux|X11|CrOS/.test(ua)) {
		device = 'Unknown';
	}

	const deviceLabel =
		device === 'Mobile'
			? 'Telemóvel'
			: device === 'Tablet'
				? 'Tablet'
				: device === 'Desktop'
					? 'Computador'
					: 'Dispositivo';
	const label = `${browser} em ${os} · ${deviceLabel}`;

	return { browser, os, device, label };
}
