-- ICCID passa a opcional (identificador fisico pode nao estar disponivel no registo).
ALTER TABLE "SimCard" ALTER COLUMN "iccid" DROP NOT NULL;
