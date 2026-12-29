# Documentação — TaxiMidia

Índice da documentação técnica da plataforma TaxiMidia.

| Documento | Conteúdo |
| :--- | :--- |
| [01-system-design.md](./01-system-design.md) | System Design & Arquitetura Técnica (SD DT): visão consolidada, fluxos, stack, infraestrutura e custos |
| [02-arquitetura-dados.md](./02-arquitetura-dados.md) | Convenções da base de dados: UUIDv7, soft deletes, migrations e PostGIS |
| [03-autenticacao-rbac.md](./03-autenticacao-rbac.md) | Better Auth, papéis globais, organizações e controlo de acesso |
| [04-configuracao-ambiente.md](./04-configuracao-ambiente.md) | Variáveis de ambiente, validação, settings editáveis e ligação ao NestJS Observe |
| [05-backup-restauro.md](./05-backup-restauro.md) | Backups frios (pg_dump/WAL-G para Backblaze B2) e procedimentos de restauro |
| [06-modulos-api.md](./06-modulos-api.md) | Inventário de módulos, rotas, filas/workers, frota/media/dashboard/settings/audit |
| [Revisão do SD DT](./Revisão%20do%20SD%20DT.md) | Revisão técnica/legal/financeira do SD DT: o que adicionar, remover e melhorar (checklist com estado) |

## Regra de ouro

**O código é a fonte de verdade.** Sempre que o SD DT e a implementação divergirem, prevalece o código e a divergência é registada na secção «Estado actual vs alvo» de `01-system-design.md`. É o caso, por exemplo, dos papéis e tipos de organização (definidos em `prisma/schema.prisma` e `src/auth/access-control/`), que seguem o código e **não** o SD DT.

O frontend (React/Mapbox) e os serviços externos do SD DT (gateway Multicaixa, AGT, Huidu) são **alvo**, não este repositório: vivem neste backend apenas como modelos Prisma e/ou filas registadas sem worker — ver `01` e `06` §1–2.
