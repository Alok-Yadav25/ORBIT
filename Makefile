SHELL := /bin/sh
.PHONY: setup dev dev-api dev-web test test-api test-web test-e2e lint build migrate seed-fixtures clean

VENV_PY := .venv/bin/python
UVICORN := .venv/bin/uvicorn
ALEMBIC := .venv/bin/alembic
PYTEST := .venv/bin/pytest
RUFF := .venv/bin/ruff

setup:
	@echo "==> Checking Python & Node versions..."
	@python3 --version
	@node --version
	@pnpm --version
	@if [ ! -d ".venv" ]; then uv venv .venv --python 3.12; fi
	@uv pip install --python $(VENV_PY) -e "./services/api[dev]"
	@pnpm install
	@node scripts/prepare_cesium_assets.mjs
	@mkdir -p .cache/orbital-data .data
	@cp -n .env.example .env || true
	@$(MAKE) migrate
	@$(MAKE) seed-fixtures
	@echo "==> Setup complete!"

migrate:
	cd services/api && ../../$(ALEMBIC) upgrade head

seed-fixtures:
	$(VENV_PY) scripts/seed_local_db.py

dev-api:
	cd services/api && ../../$(UVICORN) app.main:app --host 127.0.0.1 --port 8000 --reload

dev-web:
	pnpm --filter @orbit/web dev

dev:
	@echo "Starting ORBIT API (http://127.0.0.1:8000) and Web (http://localhost:3000)..."
	@$(MAKE) -j2 dev-api dev-web

test-api:
	cd services/api && ../../$(PYTEST) -v

test-web:
	pnpm --filter @orbit/web test

test-e2e:
	pnpm --filter @orbit/web test:e2e

test: test-api test-web

lint:
	$(RUFF) check services/api
	pnpm --filter @orbit/web lint

build:
	pnpm --filter @orbit/web build
