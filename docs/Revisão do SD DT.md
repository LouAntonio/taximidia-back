# Revisão do SD DT — O que Adicionar, Remover e Melhorar (TaxiMidia)

Documento de revisão técnica, operacional, legal e financeira do [`docs/01-system-design.md`](./01-system-design.md), cruzando o alvo de arquitectura com o estado actual da codebase e a realidade operacional de Luanda/Angola.

> **Objectivo:** servir de guia para actualizar o SD DT (manualmente ou via agente de IA), separando decisões imediatas (antes de cobrança/piloto) de evoluções de Fase 2.

> **Estado em 2026-12-29 (verificado contra o código):** já reflectido no código/docs — agendamento só por BullMQ Job Schedulers (sem `@Cron`), PostgreSQL 17 + PostGIS 3.5 na infra, Redis GEO deferido para Fase 2, retenção de GPS por job de Maintenance (sem particionamento), cleanup de media a proteger chaves de `PaymentProof`/`ProofScreenshot` (sem buckets segregados), vídeo H.264 `-crf 23` 240×80 (profile/bitrate por especificar). Todo o resto continua **aberto**, incluindo AGT, APD, segregação de buckets, anti-overbooking, Proof-of-Play/make-good, kill-switch, webhooks/reconciliação, checklist Huidu e os preços de 2026 (§3.1) — estes textos externos **não** foram revalidados contra fontes actuais nesta revisão.

---

## 1. O que ADICIONAR ao SD DT

### 1.1 Conformidade Legal e Fiscal (Angola) — *Crítico*

- [ ] **Facturação Electrónica AGT (Decreto Presidencial n.º 71/25)**
  - **Lacuna actual:** o SD DT prevê gerar faturas directamente com `PDFKit`. Um PDF gerado internamente não substitui factura fiscal certificada.
  - **Prazo:** obrigatória desde 1 de Janeiro de 2026 para Grandes Contribuintes e fornecedores do Estado, e até **31 de Dezembro de 2026** para os restantes contribuintes do Regime Geral e Simplificado do IVA (comunicação em tempo real à AGT, código de validação, QR code; coimas de 7% a 15%).
  - **Ajuste no SD DT:** adicionar integração via API com **software/ERP certificado pela AGT** (ex.: AppyPay SWEG, Primavera ou equivalente) para emissão de faturas, recibos e notas de crédito, com modo de contingência offline. Restringir o `PDFKit` a **relatórios não fiscais de Proof-of-Play**, pro-formas e extractos internos.

- [ ] **Protecção de Dados Pessoais — APD (Lei n.º 22/11)**
  - **Lacuna actual:** o servidor e os backups frios ficam alojados na Alemanha/UE (Contabo e Backblaze B2), e a plataforma trata dados pessoais (nome, e-mail, NIF, dados bancários/payout, localização de viaturas associáveis a motoristas).
  - **Ajuste no SD DT:** documentar notificação/autorização prévia junto da APD para transferência internacional e geolocalização, base legal, política de privacidade, cifragem em repouso de campos sensíveis (`payoutAccountNumber`, `taxId`) e prazos de retenção (`GpsPosition`, `AuditLog`, `ProofScreenshot`).

### 1.2 Regras de Negócio Core de DOOH

- [ ] **Motor de Inventário, Capacidade e Preços (anti-overbooking)**
  - Definir o tamanho máximo do loop por ecrã/zona (ex.: 10 slots × 30s = 5 min).
  - Definir reserva transaccional temporária de inventário enquanto o pagamento (`MCX_EXPRESS` / `IBAN_TRANSFER`) está pendente, com TTL de expiração automática.
  - Definir fórmula de preço usando `Zone.dailyPriceCents`, duração do slot, janelas horárias, descontos/pacotes e IVA.

- [ ] **Definição contratual de "Impressão" / *Proof-of-Play* e *Make-Good***
  - Sem sensor/câmara de audiência, a plataforma não mede "pessoas que viram", mas sim **exibições/playouts confirmados ou minutos de ecrã activo em zona**.
  - Definir regra de compensação (*make-good*) quando um táxi fica offline/em manutenção durante campanha paga.
  - Definir política de **conteúdo *fallback* institucional** quando não há campanhas pagas ou o loop fica vazio.

- [ ] **Kill-Switch de Emergência**
  - Fluxo de alta prioridade na fila `huidu-dispatch` para pausar/remover imediatamente um criativo em toda a frota (erro gráfico, ordem legal ou crise de marca).

- [ ] **Segregação de Buckets / Documentos Privados**
  - Actualmente o SD DT refere apenas `raw-uploads` (privado) e `ready-media` (público via CDN).
  - **Adicionar** um terceiro bucket ou prefixo privado (sem CDN pública, acesso via Presigned GET curto) exclusivamente para:
    - `PaymentProof` (comprovativos IBAN);
    - faturas fiscais PDF;
    - `ProofScreenshot` (capturas de auditoria).
  - Garantir que o worker `media-cleanup` não apague estes ficheiros como órfãos.

- [ ] **Idempotência, Webhooks e Reconciliação Financeira**
  - Webhooks Multicaixa / MCX Express (AppyPay/Proxypay): validação de assinatura (HMAC), idempotência por `gatewayTxId` e job diário de reconciliação para webhooks perdidos.
  - Regras explícitas de cálculo e aprovação em duas etapas para `Payouts` aos parceiros de frota (fixo por viatura activa vs proporcional a `activeScreenMinutes`, criação vs aprovação/pagamento `FINANCE`, comprovativo de liquidação).

### 1.3 Hardware, Conectividade & Operação (Luanda)

- [ ] **Especificidades reais da placa Huidu HD-D16 (antes de comprar as 3 amostras)**
  - **Acessórios opcionais no BOM:** confirmar custos separados de módulo 4G, módulo GPS externo e sensor de luminosidade/temperatura (não assumir incluídos na placa base).
  - **Sensor de luminosidade adaptativa:** essencial em Luanda (sol intenso de dia vs noite para visibilidade, consumo e segurança rodoviária).
  - **Topologia dupla face:** documentar como o output `240×80` é espelhado ou gerido nas duas faces do totem no tejadilho (4 × portas HUB75E).
  - **Alimentação eléctrica e térmica:** conversão estável 12V→5V (range da placa 4,2–5,5V; ~5W placa + consumo das matrizes LED), protecção de bateria do táxi no corte de ignição e dissipação térmica (caixa fechada ao sol; HD-D16 suporta −40°C a 80°C).
  - **Segurança do Huidu Gateway & CGNAT:** "IP fixo + HTTP local" não resolve conectividade nem autenticação em 4G móvel (Unitel/Africell atrás de CGNAT). Definir ligação segura (outbound/pull ou túnel/TLS + token por dispositivo/HMAC).
  - **Monitorização de consumo 4G:** métricas mensais de MB por `SimCard`, alerta de placas *chatty* ou SIMs sem saldo/offline há X horas.

### 1.4 Escala, Retenção, DR e Infraestrutura

- [ ] **Retenção e particionamento de tabelas append-only**
  - Definir janela quente para `GpsPosition` e `ImpressionEvent` (ex.: 90 dias no PostgreSQL com particionamento mensal), agregação diária em `VehicleDailyMetric` e arquivamento frio.

- [ ] **RPO / RTO e monitorização real de infraestrutura**
  - Explicitar objectivos (ex.: RPO ~5 min via WAL-G, RTO < 1 h).
  - Adicionar monitorização de CPU, RAM e **saturação do disco NVMe** na Contabo (o `Healthchecks.io` vigia apenas a execução do backup, não o disco cheio ou quedas de serviço), além de monitor externo de uptime (`/health` e `/ready`).

- [ ] **Ambiente de *Staging* e CORS do Cloudflare R2**
  - Prever ambiente de staging isolado para testes de migrations e webhooks.
  - Documentar explicitamente a configuração de **CORS no bucket `raw-uploads` do R2** (obrigatório para o Presigned PUT directo do browser no React).

---

## 2. O que REMOVER ou SIMPLIFICAR do SD DT

- [x] **Adiar Redis GEO (`GEOADD`/`GEOSEARCH`) para Fase 2** — decisão registada em `docs/01`/`docs/06`; implementação continua deferida.
  - Não está implementado na codebase e depende do *gate de hardware* (confirmar se o SDK da HD-D16 expõe GPS em tempo real).
  - No MVP, simplificar para `VehicleZone` + PostGIS.

- [x] **Remover referências a `OTP` e `pgBackRest`** — feito nos docs e no `.env.example` (verificar com grep em futuras edições).
  - O sistema já utiliza **Magic Link** e links de verificação/reset via Resend (sem `emailOTP`).
  - O sistema já adoptou **WAL-G** (não `pgBackRest`).

- [x] **Unificar o mecanismo de agendamento em BullMQ Job Schedulers** — feito: sem `@nestjs/schedule` em uso; `media-cleanup` e `midnight-cleanup` usam `upsertJobScheduler` (tz Luanda), registado em `docs/01`/`docs/06`.
  - O código importava `ScheduleModule` (`@nestjs/schedule`), mas o `media-cleanup` já usa `queue.upsertJobScheduler` do BullMQ.
  - Padronizar **apenas BullMQ Job Schedulers** no SD DT para evitar duas fontes de verdade de cron e execuções duplicadas ao escalar réplicas.

- [x] **Corrigir itens desactualizados do próprio SD DT** — feito na infra e nos docs (PG 17-3.5); manter vigilância em futuras edições do SD DT.
  - Actualizar `PostgreSQL 16 + PostGIS 3.4` para **`PostgreSQL 17 + PostGIS 3.5`**.
  - Alinhar `cleanup (03:00)` no diagrama ASCII com as duas filas reais: `media-cleanup` (horária) e `midnight-cleanup` (03:00).

- [ ] **Reavaliar Mapbox GL JS como dependência rígida**
  - O free tier do Mapbox exige cartão de crédito e tem licença proprietária (cobrando ~$5/1.000 loads após 50k/mês).
  - Marcar **MapLibre GL JS** (open source, sem lock-in) como alternativa válida — especialmente combinada com tiles OpenStreetMap/PMTiles alojados no R2.

---

## 3. O que MELHORAR / CORRIGIR no SD DT

### 3.1 Correcções e Alertas na Tabela de Custos (2026)

| Item | No SD DT actual | Ajuste / Alerta real |
| :--- | :--- | :--- |
| **Resend (Free)** | "Grátis até 3.000 e-mails/mês" | Destacar o **tecto diário de 100 e-mails/dia**. Picos de alertas `fleet-health` ou convites podem bloquear magic links e resets de senha no mesmo dia. Prever prioridade/batching ou orçamento Pro ($20/mês). |
| **Backblaze B2** | "$0 até 10 GB grátis" | Mantém 10 GB grátis e APIs padrão gratuitas, mas o excedente passou de `$6/TB` para **`$6,95/TB/mês`** (desde Maio de 2026). |
| **Contabo Cloud VPS 20** | "€8,95/mês ($9,50) — corre tudo" | Preço ronda €7–€8,95 conforme prazo, mas é VPS *unmanaged* e **SPOF**: correr Postgres + PostGIS + Redis + FFmpeg + API + Huidu Gateway na mesma máquina expõe a BD a picos de CPU/I/O do FFmpeg. Documentar limites Docker (`cpus`, `mem_limit`, `concurrency`) e plano de separação do worker de transcode / BD dedicada. |
| **NestJS Observe** | "Free: 300k eventos/mês; Pro: $29" | O Free pausa waterfalls ao ultrapassar **30k eventos/dia** e cada *span* conta como evento. Configurar *span sampling* para não esgotar cedo; Pro ($29/mês) cobre 25M eventos/mês. |
| **Custos omitidos** | — | Incluir: **subscrição/API do software certificado AGT**, **hardware/acessórios** (módulo 4G, GPS, sensores, PSU 12V→5V), **cartão/câmbio USD→AOA** para pagar SaaS externos, comissões percentuais do gateway Multicaixa e eventual **canal SMS** futuro para motoristas/cooperativas. |

### 3.2 Clareza Técnica, Diagramas e Contratos

- [ ] **Separar "Arquitectura Alvo" de "Estado Actual" + criar ADRs (`docs/adr/`)**
  - Mover decisões históricas e justificação de escolhas para ADRs curtos e datados:
    - Express vs NodeAdapter/Fastify (por causa do Better Auth e Bull Board);
    - WAL-G vs pgBackRest;
    - Magic Link vs OTP;
    - Sem `AGENCY` e sem `fluent-ffmpeg`;
    - Huidu HD-D16 vs Xixun Y12 (após gate de compra).

- [ ] **Adicionar diagrama de sequência ponta-a-ponta**
  - `Upload R2 (raw) → Transcode/MD5 → Moderação → Reserva de Slot → Pagamento/Webhook → Factura AGT → Huidu Dispatch → Screenshot/Proof-of-Play → Payout`.

- [ ] **Documentar máquinas de estado e transições permitidas**
  - Para `Campaign`, `Creative`, `Invoice`, `Payment`, `Payout` e `CampaignVehicleSyncStatus` (incluindo quem pode executar cada transição: papel global vs papel de organização vs worker).

- [ ] **Formalizar propagação do `X-Request-Id` e cifragem**
  - Explicitar cada salto: `React → HTTP → AsyncLocalStorage → payload BullMQ → restauro no worker → Huidu Gateway → AuditLog`.
  - Documentar mascaramento e cifragem em repouso para `payoutAccountNumber` e `taxId`.

- [ ] **Explicitar o *trade-off* de "sem WhatsApp"**
  - Óptimo para conter custo/complexidade no MVP, mas em Angola parceiros de frota e motoristas raramente monitorizam e-mail. Documentar dependência do Portal + eventual fallback SMS futuro para alertas críticos de ecrã/energia/SIM.

- [ ] **Especificar perfil exacto de vídeo aceite pelo hardware**
  - O `MediaTranscoder` actual codifica H.264 com `-crf 23` para `240×80` a 30 fps sem áudio. Documentar profile H.264 exigido (Baseline vs Main), bitrate máximo alvo (para manter ~2 MB em 30s) e duração mínima/máxima permitida conforme HD-D16 / Xixun Y12.

---

## 4. Ordem de Prioridade Sugerida para Actualizar o SD DT

1. **Imediato (antes de cobrar o 1.º cliente):**
   - Facturação Electrónica AGT (substituir `PDFKit` como emissor fiscal);
   - Segregação de buckets privados (`PaymentProof`, faturas PDF, `ProofScreenshot`);
   - Regras de *Proof-of-Play*, *make-good*, kill-switch e reserva de slots anti-overbooking;
   - Idempotência e reconciliação de webhooks Multicaixa + fluxo de aprovação de `Payouts`.
2. **Antes de comprar as 3 amostras / piloto:**
   - Checklist completo da Huidu HD-D16 (4G/GPS opcionais, sensor brilho, dupla face, 12V→5V, térmica, CGNAT/segurança);
   - Perfil exato de encoding H.264;
   - Mover Redis GEO para Fase 2.
3. **Antes de produção pública:**
   - Conformidade APD (Lei n.º 22/11);
   - Retenção/particionamento de `GpsPosition` e `ImpressionEvent`;
   - RPO/RTO, staging, CORS do R2, limites de CPU/RAM do FFmpeg e alertas de NVMe/SIM 4G;
   - Actualização da tabela de custos (Resend 100/dia, B2 $6,95/TB, Observe 30k/dia e custos omitidos);
   - Limpeza de referências antigas (`OTP`, `pgBackRest`, `PG 16`, `ScheduleModule`) e criação de `docs/adr/`.