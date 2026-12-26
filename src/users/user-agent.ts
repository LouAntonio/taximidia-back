export interface ParsedUserAgent {
	browser: string;
	os: string;
	device: 'Desktop' | 'Mobile' | 'Tablet' | 'Unknown';
}

/** Parser mínimo e determinístico de User-Agents para etiquetas de dispositivo. */
export function parseUserAgent(
	userAgent: string | null | undefined,
): ParsedUserAgent {
	if (!userAgent) {
		return { browser: 'Unknown', os: 'Unknown', device: 'Unknown' };
	}
	const ua = userAgent;

	let browser = 'Unknown';
	if (/Edg\//.test(ua)) browser = 'Edge';
	else if (/OPR\/|Opera/.test(ua)) browser = 'Opera';
	else if (/YaBrowser\//.test(ua)) browser = 'Yandex';
	else if (/Chrome\//.test(ua)) browser = 'Chrome';
	else if (/Firefox\//.test(ua)) browser = 'Firefox';
	else if (/Safari\//.test(ua)) browser = 'Safari';

	let os = 'Unknown';
	if (/Windows NT/.test(ua)) os = 'Windows';
	else if (/Android/.test(ua)) os = 'Android';
	else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
	else if (/Mac OS X|Macintosh/.test(ua)) os = 'macOS';
	else if (/Linux/.test(ua)) os = 'Linux';

	let device: ParsedUserAgent['device'] = 'Desktop';
	if (/iPad/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) {
		device = 'Tablet';
	} else if (/Mobile|iPhone|iPod/.test(ua)) {
		device = 'Mobile';
	} else if (!/Windows|Macintosh|Linux|X11/.test(ua)) {
		device = 'Unknown';
	}

	return { browser, os, device };
}
