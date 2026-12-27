/**
 * Utilitário para formatação consistente de respostas de API.
 *
 * Todas as rotas devem usar este padrão:
 *   { statusCode: number, success: boolean, data: any, message: string }
 *
 * O codex segue o princípio de formatação manual (sem interceptor),
 * para manter o controle explícito em cada endpoint.
 */
export function formatResponse(
	status: number,
	success: boolean,
	data: any,
	message: string,
): Record<string, unknown> {
	return {
		statusCode: status,
		success,
		data,
		message,
	};
}

/**
 * Atalhos para códigos de sucesso mais comuns.
 */
export const ok = (
	data: any,
	message: string = 'Operação realizada com sucesso',
) => formatResponse(200, true, data, message);

export const created = (data: any, message: string = 'Recurso criado') =>
	formatResponse(201, true, data, message);

export const noContent = (message: string = 'Sem conteúdo') =>
	formatResponse(204, true, null, message);

/**
 * Atalhos para códigos de erro.
 */
export const badRequest = (message: string = 'Requisição inválida') =>
	formatResponse(400, false, null, message);

export const unauthorized = (message: string = 'Não autorizado') =>
	formatResponse(401, false, null, message);

export const forbidden = (message: string = 'Proibido') =>
	formatResponse(403, false, null, message);

export const notFound = (message: string = 'Não encontrado') =>
	formatResponse(404, false, null, message);

export const conflict = (message: string = 'Conflito') =>
	formatResponse(409, false, null, message);

export const unprocessableEntity = (
	message: string = 'Entidade não processável',
) => formatResponse(422, false, null, message);

export const internalError = (message: string = 'Erro interno do servidor') =>
	formatResponse(500, false, null, message);
