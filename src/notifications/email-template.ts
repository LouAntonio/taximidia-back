const BRAND = {
	blue: '#0095e8',
	yellow: '#ffc400',
	black: '#000000',
	bg: '#f7f6f3',
	border: '#eceae7',
	muted: '#666666',
};

export function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, (char) => {
		const map: Record<string, string> = {
			'&': '&amp;',
			'<': '&lt;',
			'>': '&gt;',
			'"': '&quot;',
			"'": '&#39;',
		};
		return map[char] ?? char;
	});
}

export interface EmailTemplateOptions {
	siteUrl: string;
	preheader?: string;
	title: string;
	intro?: string;
	contentHtml: string;
	ctaLabel?: string;
	ctaUrl?: string;
	footerNote?: string;
}

export function renderBrandedEmail(options: EmailTemplateOptions): string {
	const siteUrl = (options.siteUrl ?? '').replace(/\/$/, '');
	const logoUrl = `${siteUrl}/images/logo.png`;
	const preheader = options.preheader
		? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(options.preheader)}</div>`
		: '';
	const intro = options.intro
		? `<p style="margin:0 0 20px;font-size:15px;line-height:1.7;color:#2a2a2a;">${escapeHtml(options.intro)}</p>`
		: '';
	const cta =
		options.ctaLabel && options.ctaUrl
			? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 8px;">
					<tr>
						<td style="border-radius:999px;background:${BRAND.blue};">
							<a href="${escapeHtml(options.ctaUrl)}" style="display:inline-block;padding:14px 28px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;">${escapeHtml(options.ctaLabel)}</a>
						</td>
					</tr>
				</table>
				<p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:${BRAND.muted};">Se o botão não funcionar, copie este link:<br><a href="${escapeHtml(options.ctaUrl)}" style="color:${BRAND.blue};word-break:break-all;">${escapeHtml(options.ctaUrl)}</a></p>`
			: '';
	const footerNote = options.footerNote
		? `<p style="margin:0 0 10px;font-size:12px;line-height:1.6;color:${BRAND.muted};">${escapeHtml(options.footerNote)}</p>`
		: '';

	return `<!DOCTYPE html>
<html lang="pt">
<head>
	<meta charset="UTF-8">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<title>${escapeHtml(options.title)}</title>
</head>
<body style="margin:0;padding:0;font-family:'Space Grotesk',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:${BRAND.bg};color:${BRAND.black};">
	${preheader}
	<table width="100%" cellpadding="0" cellspacing="0" role="presentation">
		<tr>
			<td align="center" style="padding:32px 16px;">
				<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="max-width:620px;background:#ffffff;border:1px solid ${BRAND.border};border-radius:20px;overflow:hidden;">
					<tr>
						<td style="background:${BRAND.black};padding:28px 30px;">
							<table cellpadding="0" cellspacing="0" role="presentation">
								<tr>
									<td style="vertical-align:middle;padding-right:14px;">
										<img src="${escapeHtml(logoUrl)}" alt="TáxiMídia" width="44" height="44" style="display:block;width:44px;height:44px;border-radius:10px;object-fit:cover;border:0;">
									</td>
									<td style="vertical-align:middle;">
										<p style="margin:0;font-size:22px;font-weight:700;line-height:1.1;letter-spacing:-0.02em;"><span style="color:${BRAND.blue};">Táxi</span><span style="color:${BRAND.yellow};">Mídia</span></p>
										<p style="margin:5px 0 0;font-size:11px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:#9dd8fb;">Publicidade em movimento</p>
									</td>
								</tr>
							</table>
						</td>
					</tr>
					<tr>
						<td style="padding:32px 30px;">
							<h1 style="margin:0 0 16px;font-size:24px;line-height:1.25;font-weight:700;color:${BRAND.black};letter-spacing:-0.02em;">${escapeHtml(options.title)}</h1>
							${intro}
							<div style="font-size:15px;line-height:1.7;color:#2a2a2a;">${options.contentHtml}</div>
							${cta}
						</td>
					</tr>
					<tr>
						<td style="padding:22px 30px;border-top:1px solid ${BRAND.border};background:#fcfcfa;">
							${footerNote}
							<p style="margin:0 0 4px;font-size:12px;font-weight:700;color:${BRAND.black};">TáxiMídia</p>
							<p style="margin:0;font-size:12px;line-height:1.7;color:${BRAND.muted};">Publicidade em movimento · Luanda, Angola<br>
							<a href="mailto:comercial@taximidia.ao" style="color:${BRAND.blue};text-decoration:none;">comercial@taximidia.ao</a> · <a href="tel:+244938725006" style="color:${BRAND.blue};text-decoration:none;">+244 938 725 006</a></p>
							<p style="margin:10px 0 0;font-size:11px;color:#8a8a8a;"><a href="${escapeHtml(siteUrl)}" style="color:#8a8a8a;text-decoration:none;">${escapeHtml(siteUrl)}</a></p>
						</td>
					</tr>
				</table>
			</td>
		</tr>
	</table>
</body>
</html>`;
}
