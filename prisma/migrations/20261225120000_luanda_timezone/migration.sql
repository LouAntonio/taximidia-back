-- Todo o projecto opera no timezone de Luanda (Africa/Luanda, UTC+1 sem DST).
-- O Prisma guarda DateTime como TIMESTAMP(3) sem timezone; definir o timezone da
-- base garante que CURRENT_TIMESTAMP e as funções de data usam o horário de Luanda.
DO $$
BEGIN
	EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), 'Africa/Luanda');
END $$;

SET TIME ZONE 'Africa/Luanda';
