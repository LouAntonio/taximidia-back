/** Converte os headers crus do Express para o `Headers` web que o Better Auth espera. */
export function toWebHeaders(
	raw: Record<string, string | string[] | undefined>,
): Headers {
	const headers = new Headers();
	for (const [name, value] of Object.entries(raw)) {
		if (Array.isArray(value)) {
			for (const item of value) headers.append(name, item);
		} else if (value !== undefined) {
			headers.set(name, value);
		}
	}
	return headers;
}
