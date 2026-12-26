import { ConflictException, NotFoundException } from '@nestjs/common';

interface PrismaLikeError {
	code?: string;
	cause?: unknown;
}

function errorCode(error: unknown): string | undefined {
	let current: unknown = error;
	for (let depth = 0; depth < 5 && current; depth++) {
		if (typeof current === 'object' && 'code' in current) {
			const code = (current as PrismaLikeError).code;
			if (typeof code === 'string') return code;
		}
		current = (current as PrismaLikeError | null)?.cause;
	}
	return undefined;
}

/** Converte violações de unicidade/registo ausente do Prisma em erros HTTP. */
export function mapPrismaError(error: unknown): never {
	const code = errorCode(error);
	if (code === 'P2002') {
		throw new ConflictException(
			'Registo já existe (constraint de unicidade)',
		);
	}
	if (code === 'P2025') {
		throw new NotFoundException('Registo não encontrado');
	}
	throw error;
}

export async function withPrismaErrors<T>(fn: () => Promise<T>): Promise<T> {
	try {
		return await fn();
	} catch (error) {
		mapPrismaError(error);
	}
}
