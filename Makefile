COMPOSE_FILE := docker-compose.yml
COMPOSE := docker compose -f $(COMPOSE_FILE)
NETWORK := taximidia
BLUE := taximidia-api-blue
GREEN := taximidia-api-green
ACTIVE_FILE := .active-color

.PHONY: help network build build-blue build-green up down start stop restart logs ps config health migrate swap rollback recreate clean generate-caddyfile

help:
	@echo "Comandos disponíveis:"
	@echo "  make network      - Cria a rede $(NETWORK) se não existir"
	@echo "  make build        - Build das imagens blue e green"
	@echo "  make build-blue   - Build apenas da imagem blue"
	@echo "  make build-green  - Build apenas da imagem green"
	@echo "  make up           - Sobe infra + api-blue + caddy (deploy inicial, cor blue)"
	@echo "  make down         - Remove os resources do compose (volumes e rede ficam)"
	@echo "  make start        - Inicia os containers existentes"
	@echo "  make stop         - Para os containers"
	@echo "  make restart      - Reinicia os containers"
	@echo "  make logs         - Exibe logs em tempo real"
	@echo "  make ps           - Mostra status dos serviços"
	@echo "  make config       - Valida e renderiza o compose"
	@echo "  make health       - Aguarda um container ficar healthy (CONTAINER=...)"
	@echo "  make migrate      - Migrations Prisma one-off na imagem da cor activa"
	@echo "  make swap         - Aponta o Caddy para a outra cor (já a correr e healthy)"
	@echo "  make rollback     - Volta à cor anterior parada e troca o tráfego de volta"
	@echo "  make recreate     - Deploy zero downtime blue/green (build+migrate+health+swap)"
	@echo "  make clean        - Prune de imagens/build cache não usados (manual)"

network:
	@docker network inspect $(NETWORK) >/dev/null 2>&1 || docker network create $(NETWORK)

generate-caddyfile:
	@COLOR=$${COLOR:-blue}; \
	sed "s/__UPSTREAM__/taximidia-api-$$COLOR/" Caddyfile.template > Caddyfile.active; \
	echo "Caddyfile.active -> taximidia-api-$$COLOR"

build: network
	$(COMPOSE) build api-blue api-green

build-blue: network
	$(COMPOSE) build api-blue

build-green: network
	$(COMPOSE) build api-green

up: network
	@$(MAKE) --no-print-directory generate-caddyfile COLOR=blue
	$(COMPOSE) up -d postgres redis
	@$(MAKE) --no-print-directory health CONTAINER=taximidia-postgres
	@$(MAKE) --no-print-directory health CONTAINER=taximidia-redis
	$(COMPOSE) build api-blue
	$(COMPOSE) run --rm --no-deps --name taximidia-migrate api-blue ./node_modules/.bin/prisma migrate deploy
	$(COMPOSE) up -d --no-deps api-blue
	@$(MAKE) --no-print-directory health CONTAINER=$(BLUE)
	$(COMPOSE) up -d --no-deps caddy
	@echo blue > $(ACTIVE_FILE)
	@echo "Deploy inicial concluído. Activo: $(BLUE) via Caddy (80/443)."

down:
	$(COMPOSE) down

start:
	$(COMPOSE) start

stop:
	$(COMPOSE) stop

restart:
	$(COMPOSE) restart

logs:
	$(COMPOSE) logs -f api-blue api-green caddy postgres redis

ps:
	$(COMPOSE) ps

config:
	$(COMPOSE) config

health:
	@CONTAINER="$(or $(CONTAINER),$(BLUE))"; \
	n=0; \
	until [ "$$(docker inspect -f '{{.State.Health.Status}}' "$$CONTAINER" 2>/dev/null)" = "healthy" ]; do \
		n=$$((n+1)); \
		if [ $$n -gt 40 ]; then \
			echo "ERRO: $$CONTAINER nao ficou healthy em tempo util."; \
			docker ps -a --filter name=$$CONTAINER; \
			exit 1; \
		fi; \
		echo "Aguardando $$CONTAINER ficar healthy..."; \
		sleep 3; \
	done; \
	echo "$$CONTAINER healthy."

migrate: network
	@set -e; \
	ACTIVE=$$(cat $(ACTIVE_FILE) 2>/dev/null || true); \
	if [ "$$ACTIVE" != "blue" ] && [ "$$ACTIVE" != "green" ]; then ACTIVE=blue; fi; \
	$(COMPOSE) up -d postgres redis; \
	echo "Migrations na imagem da cor $$ACTIVE..."; \
	$(COMPOSE) run --rm --no-deps --name taximidia-migrate api-$$ACTIVE ./node_modules/.bin/prisma migrate deploy

swap:
	@set -e; \
	ACTIVE=$$(cat $(ACTIVE_FILE) 2>/dev/null || true); \
	if [ -z "$$ACTIVE" ]; then ACTIVE=$$(docker ps --filter name=taximidia-api- --format '{{.Names}}' | grep -E '^($(BLUE)|$(GREEN))$$' | sed 's/^taximidia-api-//' | head -n 1); fi; \
	if [ "$$ACTIVE" != "blue" ] && [ "$$ACTIVE" != "green" ]; then ACTIVE=blue; fi; \
	if [ "$$ACTIVE" = "blue" ]; then NEXT=green; else NEXT=blue; fi; \
	if ! docker ps --format '{{.Names}}' | grep -qx "taximidia-api-$$NEXT"; then echo "ERRO: taximidia-api-$$NEXT nao esta a correr; usa make rollback ou make recreate"; exit 1; fi; \
	echo "Activo: taximidia-api-$$ACTIVE -> Alternando Caddy para taximidia-api-$$NEXT"; \
	COLOR=$$NEXT $(MAKE) --no-print-directory generate-caddyfile; \
	docker exec taximidia-caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile; \
	echo $$NEXT > $(ACTIVE_FILE); \
	echo "Activo: taximidia-api-$$NEXT"

rollback:
	@set -e; \
	ACTIVE=$$(cat $(ACTIVE_FILE) 2>/dev/null || true); \
	if [ "$$ACTIVE" != "blue" ] && [ "$$ACTIVE" != "green" ]; then ACTIVE=blue; fi; \
	if [ "$$ACTIVE" = "blue" ]; then NEXT=green; else NEXT=blue; fi; \
	echo "Rollback: taximidia-api-$$ACTIVE -> taximidia-api-$$NEXT"; \
	$(COMPOSE) up -d --no-deps api-$$NEXT; \
	$(MAKE) --no-print-directory health CONTAINER=taximidia-api-$$NEXT; \
	$(MAKE) --no-print-directory swap; \
	$(COMPOSE) stop api-$$ACTIVE; \
	echo "Rollback concluido. Activo: taximidia-api-$$NEXT (anterior parado, imagem preservada)"

recreate: network
	@set -e; \
	ACTIVE=$$(cat $(ACTIVE_FILE) 2>/dev/null || true); \
	if [ -z "$$ACTIVE" ]; then ACTIVE=$$(docker ps --filter name=taximidia-api- --format '{{.Names}}' | grep -E '^($(BLUE)|$(GREEN))$$' | sed 's/^taximidia-api-//' | head -n 1); fi; \
	if [ "$$ACTIVE" != "blue" ] && [ "$$ACTIVE" != "green" ]; then ACTIVE=blue; fi; \
	if [ "$$ACTIVE" = "blue" ]; then NEXT=green; else NEXT=blue; fi; \
	echo "Activo: taximidia-api-$$ACTIVE -> Deploy zero downtime para taximidia-api-$$NEXT"; \
	$(COMPOSE) up -d postgres redis; \
	$(MAKE) --no-print-directory health CONTAINER=taximidia-postgres; \
	$(MAKE) --no-print-directory health CONTAINER=taximidia-redis; \
	$(COMPOSE) build api-$$NEXT; \
	echo "Migrations one-off na imagem $$NEXT..."; \
	$(COMPOSE) run --rm --no-deps --name taximidia-migrate api-$$NEXT ./node_modules/.bin/prisma migrate deploy; \
	$(COMPOSE) up -d --no-deps api-$$NEXT; \
	$(MAKE) --no-print-directory health CONTAINER=taximidia-api-$$NEXT; \
	echo "A trocar o Caddy para taximidia-api-$$NEXT..."; \
	COLOR=$$NEXT $(MAKE) --no-print-directory generate-caddyfile; \
	docker exec taximidia-caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile; \
	if ! docker exec taximidia-caddy wget -qO- http://taximidia-api-$$NEXT:3000/ready >/dev/null 2>&1; then \
		echo "ERRO: verificacao pos-swap falhou; a repor taximidia-api-$$ACTIVE"; \
		COLOR=$$ACTIVE $(MAKE) --no-print-directory generate-caddyfile; \
		docker exec taximidia-caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile || true; \
		exit 1; \
	fi; \
	echo $$NEXT > $(ACTIVE_FILE); \
	$(COMPOSE) stop api-$$ACTIVE; \
	echo "Deploy concluido. Activo: taximidia-api-$$NEXT (anterior parado para rollback)"

clean:
	docker image prune -f
	docker builder prune -f
