# ============================================================
# Thirlwall.ca - Family Ancestry Website
# ============================================================
#
# A private, invite-only ancestry charting website for the
# Thirlwall family. Features interactive family tree, migration
# map, stories, photos, and collaborative genealogy tools.
#
# Tech Stack:
#   Frontend: React 19, TypeScript, Vite, Tailwind v4, shadcn/ui,
#             TanStack Router + Query, Zustand, MapLibre GL,
#             React Flow, Tesseract.js (OCR)
#   Backend:  FastAPI, Python 3.12+, Poetry, SQLAlchemy 2.0 async,
#             Alembic, Pydantic v2, boto3 (Cognito, S3, SES)
#   Database: PostgreSQL 15 (production), 18 (local)
#   Infra:    Terraform (modular), AWS (Cognito, S3, CloudFront,
#             EC2, Route53, SES, ACM)
#
# Project Structure:
#   frontend/     React SPA (Vite, Yarn v4)
#   backend/      FastAPI app (Poetry)
#   terraform/    Infrastructure as Code (modular)
#   docker/       Docker Compose for local PostgreSQL
#
# Frontend Pages:
#   /home           Family dashboard (role-based, stats, activity)
#   /tree           Interactive family tree (couple nodes, semantic zoom)
#   /map            Migration map (ancestor trails, timeline playback)
#   /search         Person search
#   /person/:id     Person profile (tabs: overview, story, gallery, details)
#   /person/:id/story      Life story + timeline + discussion
#   /person/:id/story-edit Story editor
#   /related        "How Are We Related?" tool
#   /stats          Family statistics (names, lifespans, geography)
#   /calendar       Anniversary/memorial calendar (month grid)
#   /questions      "Ask the Family" Q&A board
#   /research       Collaborative research notes
#   /traditions     Family recipes & traditions
#   /settings       Password change
#   /admin          Administration (users, signup codes, errors, audit)
#   /login          Login page
#   /request-access Signup request (with optional signup code)
#   /onboard        Password setup after approval
#
# Backend API Endpoints (all prefixed /api/v1/):
#   /auth/*              Login, signup, onboard, refresh, magic link
#   /admin/*             Users, signup requests/codes, audit logs, errors
#   /persons/*           CRUD, summary, suggestions, profile photo, residences
#   /relationships/*     CRUD
#   /tree/*              Full tree, subtree, ancestors, descendants, expand, relationship path
#   /map/*               Places, ancestor trail, person context
#   /stories/*           CRUD
#   /comments/*          CRUD with likes
#   /media/*             CRUD, upload
#   /migrations/*        CRUD
#   /timeline-events/*   CRUD with reorder
#   /memories/*          CRUD (viewer-accessible)
#   /traditions/*        CRUD
#   /questions/*         CRUD with answers
#   /research/*          CRUD with status tracking
#   /challenges/*        CRUD with progress + leaderboard
#   /photo-tags/*        CRUD (person tagging on photos)
#   /photo-comparisons/* CRUD (then-and-now pairs)
#   /historical-records/* CRUD (census, immigration, etc.)
#   /calendar/*          Monthly events, iCal export
#   /search              Full-text person search
#   /stats               Family statistics
#   /dashboard           Home page data (on-this-day, activity, stats)
#   /locations/*         CRUD
#   /users/*             CRUD
#
# Database Tables (21+):
#   users, persons, relationships, locations, migrations,
#   person_residences, person_alternate_names, media, media_persons,
#   stories, story_persons, comments, comment_likes, timeline_events,
#   signup_requests, onboard_tokens, signup_codes,
#   memories, person_photo_tags, family_traditions, family_tradition_persons,
#   family_questions, family_answers, research_notes,
#   family_challenges, challenge_progress, photo_comparisons,
#   historical_records, audit_logs, error_logs
#
# ============================================================

.PHONY: help setup setup-fe setup-be dev dev-fe dev-be
.PHONY: db-up db-down db-migrate db-revision db-reset db-seed
.PHONY: build-fe deploy-fe deploy-be deploy deploy-frontend deploy-backend
.PHONY: lint lint-fe lint-be test test-fe test-be typecheck
.PHONY: invite-user list-users set-role
.PHONY: import-gedcom import-gedcom-dry
.PHONY: logs ssh ses-status ses-test
.PHONY: backup-install backup-now backup-media backup-alerts backup-status backup-download restore-test restore-production

# AWS profile for this project (empty = default profile)
AWS_PROFILE ?=
AWS_PROFILE_FLAG := $(if $(AWS_PROFILE),--profile $(AWS_PROFILE),)
AWS_REGION := us-east-1
AWS_FLAGS := --region $(AWS_REGION) $(AWS_FLAGS)
TF_DIR := terraform/environments/production

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-20s\033[0m %s\n", $$1, $$2}'

# ============================================================
# Setup
# ============================================================
setup: setup-fe setup-be ## Install all dependencies

setup-fe: ## Install frontend dependencies (Yarn v4)
	cd frontend && corepack enable && yarn install

setup-be: ## Install backend dependencies (Poetry)
	cd backend && poetry install

# ============================================================
# Development
# ============================================================
dev: ## Start frontend + backend concurrently
	@make dev-be &
	@make dev-fe

dev-fe: ## Start frontend dev server (Vite, port 5173)
	cd frontend && yarn dev

dev-be: ## Start backend dev server (Uvicorn, port 8000)
	cd backend && poetry run uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

# ============================================================
# Database (PostgreSQL 18 via Docker Compose)
# ============================================================
db-up: ## Start PostgreSQL via Docker Compose
	docker compose -f docker/docker-compose.yml up -d postgres

db-down: ## Stop PostgreSQL
	docker compose -f docker/docker-compose.yml down

db-migrate: ## Run all pending Alembic migrations
	cd backend && poetry run alembic upgrade head

db-revision: ## Create new Alembic migration (MSG required)
	@if [ -z "$(MSG)" ]; then echo "Usage: make db-revision MSG='add persons table'"; exit 1; fi
	cd backend && poetry run alembic revision --autogenerate -m "$(MSG)"

db-reset: ## Drop and recreate database (destructive!)
	@echo "WARNING: This will destroy all data!"
	@read -p "Continue? [y/N] " confirm && [ "$$confirm" = "y" ] || exit 1
	cd backend && poetry run alembic downgrade base && poetry run alembic upgrade head

db-seed: ## Seed database with initial data
	cd backend && poetry run python -m scripts.seed_data

# ============================================================
# Build & Deploy (AWS: S3/CloudFront + EC2)
# ============================================================
TF_OUTPUT = terraform -chdir=$(TF_DIR) output -raw

# Settings are baked into the bundle, so take them from Terraform rather than
# from whatever .env files happen to be on this machine.
build-fe: ## Build frontend for production
	@set -e; \
	pool=$$($(TF_OUTPUT) cognito_user_pool_id); \
	client=$$($(TF_OUTPUT) cognito_client_id); \
	test -n "$$pool" -a -n "$$client" || { echo "Terraform returned no Cognito IDs, so sign-in would not work. Nothing was built."; exit 1; }; \
	cd frontend; \
	yarn install --immutable; \
	VITE_API_URL=/api/v1 VITE_COGNITO_USER_POOL_ID="$$pool" VITE_COGNITO_CLIENT_ID="$$client" yarn build; \
	grep -rqF "$$pool" dist/assets || { echo "The build is missing its sign-in settings, so it was not deployed."; exit 1; }

deploy-fe: build-fe ## Build and deploy frontend to S3 + invalidate CloudFront
	$(eval CF_DIST := $(shell cd $(TF_DIR) && terraform output -raw cloudfront_distribution_id))
	aws s3 sync frontend/dist/ s3://thirlwall-frontend/ --delete $(AWS_FLAGS)
	aws cloudfront create-invalidation \
		--distribution-id $(CF_DIST) \
		--paths "/*" $(AWS_FLAGS)

deploy-be: ## Deploy backend to EC2 (rsync + migrate + restart)
	$(eval EC2_IP := $(shell cd $(TF_DIR) && terraform output -raw ec2_public_ip))
	rsync -avz -e "ssh -i ~/.ssh/thirlwall-key.pem" \
		--exclude='__pycache__' --exclude='.venv' --exclude='tests' --exclude='.env' \
		backend/ ec2-user@$(EC2_IP):~/app/
	ssh -i ~/.ssh/thirlwall-key.pem ec2-user@$(EC2_IP) '\
		cd ~/app && \
		export POETRY_VIRTUALENVS_IN_PROJECT=true && \
		poetry install --no-interaction --no-root && \
		poetry run alembic upgrade head && \
		sudo systemctl restart thirlwall-api'

deploy: deploy-fe deploy-be ## Deploy both frontend and backend

deploy-frontend: deploy-fe ## Alias for deploy-fe
deploy-backend: deploy-be ## Alias for deploy-be

# ============================================================
# Quality
# ============================================================
lint: lint-be lint-fe ## Run all linters

lint-fe: ## Lint frontend (ESLint)
	cd frontend && yarn lint

lint-be: ## Lint backend (Ruff)
	cd backend && poetry run ruff check .

typecheck: ## Type check frontend (TypeScript)
	cd frontend && yarn tsc --noEmit

test: test-be test-fe ## Run all tests

test-be: ## Run backend tests (pytest)
	cd backend && poetry run pytest -v

test-fe: ## Run frontend tests
	cd frontend && yarn test

test-e2e: ## Run browser tests (needs `make db-up`; uses its own thirlwall_e2e database)
	-@docker compose -f docker/docker-compose.yml exec -T postgres createdb -U thirlwall thirlwall_e2e 2>/dev/null
	docker compose -f docker/docker-compose.yml exec -T postgres psql -q -U thirlwall thirlwall_e2e < docker/init.sql
	cd frontend && yarn playwright install chromium
	cd frontend && yarn build:e2e && yarn test:e2e

audit: ## Check dependencies for known vulnerabilities
	cd frontend && yarn npm audit --all --recursive
	cd backend && pipx run pip-audit --path "$$(poetry run python -c 'import site; print(site.getsitepackages()[0])')" $(AUDIT_IGNORES)

# No fixed release exists, and Pillow's ImageMath, which this is about, isn't used.
AUDIT_IGNORES := --ignore-vuln CVE-2026-137940

# ============================================================
# User Management (AWS Cognito)
# ============================================================
invite-user: ## Invite user via Cognito (EMAIL and ROLE required)
	@if [ -z "$(EMAIL)" ] || [ -z "$(ROLE)" ]; then \
		echo "Usage: make invite-user EMAIL=user@example.com ROLE=viewer"; \
		echo "Roles: admin, editor, viewer"; \
		exit 1; \
	fi
	$(eval POOL_ID := $(shell cd $(TF_DIR) && terraform output -raw cognito_user_pool_id))
	aws cognito-idp admin-create-user \
		--user-pool-id $(POOL_ID) \
		--username $(EMAIL) \
		--user-attributes Name=email,Value=$(EMAIL) Name=email_verified,Value=true Name=custom:role,Value=$(ROLE) \
		--desired-delivery-mediums EMAIL \
		$(AWS_FLAGS)

list-users: ## List all Cognito users
	$(eval POOL_ID := $(shell cd $(TF_DIR) && terraform output -raw cognito_user_pool_id))
	aws cognito-idp list-users \
		--user-pool-id $(POOL_ID) \
		$(AWS_FLAGS)

set-role: ## Change user role in Cognito (EMAIL and ROLE required)
	@if [ -z "$(EMAIL)" ] || [ -z "$(ROLE)" ]; then \
		echo "Usage: make set-role EMAIL=user@example.com ROLE=admin"; \
		echo "Roles: admin, editor, viewer"; \
		exit 1; \
	fi
	$(eval POOL_ID := $(shell cd $(TF_DIR) && terraform output -raw cognito_user_pool_id))
	aws cognito-idp admin-update-user-attributes \
		--user-pool-id $(POOL_ID) \
		--username $(EMAIL) \
		--user-attributes Name=custom:role,Value=$(ROLE) \
		$(AWS_FLAGS)

# ============================================================
# GEDCOM Import
# ============================================================
import-gedcom: ## Import GEDCOM file (FILE required)
	@if [ -z "$(FILE)" ]; then echo "Usage: make import-gedcom FILE=/path/to/file.ged"; exit 1; fi
	cd backend && poetry run python -m scripts.import_gedcom $(FILE)

import-gedcom-dry: ## Dry-run GEDCOM import (FILE required)
	@if [ -z "$(FILE)" ]; then echo "Usage: make import-gedcom-dry FILE=/path/to/file.ged"; exit 1; fi
	cd backend && poetry run python -m scripts.import_gedcom $(FILE) --dry-run

# ============================================================
# Operations
# ============================================================
logs: ## Tail production API logs
	$(eval EC2_IP := $(shell cd $(TF_DIR) && terraform output -raw ec2_public_ip))
	ssh -i ~/.ssh/thirlwall-key.pem ec2-user@$(EC2_IP) 'sudo journalctl -u thirlwall-api -f'

ssh: ## SSH into production EC2
	$(eval EC2_IP := $(shell cd $(TF_DIR) && terraform output -raw ec2_public_ip))
	ssh -i ~/.ssh/thirlwall-key.pem ec2-user@$(EC2_IP)

ses-status: ## Diagnose why emails are not being delivered (SES sandbox, DNS, DKIM)
	cd backend && $(if $(AWS_PROFILE),AWS_PROFILE=$(AWS_PROFILE)) poetry run python -m scripts.check_ses --region $(AWS_REGION)

ses-test: ## Send a real test email (TO required)
	@if [ -z "$(TO)" ]; then echo "Usage: make ses-test TO=you@example.com"; exit 1; fi
	cd backend && $(if $(AWS_PROFILE),AWS_PROFILE=$(AWS_PROFILE)) poetry run python -m scripts.check_ses --region $(AWS_REGION) --to $(TO)

# ============================================================
# Backups (see docs/backups.md)
# ============================================================
BACKUP_REGION := us-west-2
SERVER_KEY := ~/.ssh/thirlwall-key.pem

backup-install: ## Install the nightly database backup on the server and run it once
	@set -e; \
	ip=$$($(TF_OUTPUT) ec2_public_ip); bucket=$$($(TF_OUTPUT) database_backup_bucket); \
	test -n "$$ip" -a -n "$$bucket"; \
	scp -q -i $(SERVER_KEY) ops/backup/backup.sh ops/backup/restore.sh ops/backup/thirlwall-backup.service ops/backup/thirlwall-backup.timer ec2-user@$$ip:/tmp/; \
	ssh -i $(SERVER_KEY) ec2-user@$$ip "set -e; cd /tmp; \
		sudo install -m 755 backup.sh /usr/local/sbin/thirlwall-backup; \
		sudo install -m 755 restore.sh /usr/local/sbin/thirlwall-restore; \
		sudo install -m 644 thirlwall-backup.service thirlwall-backup.timer /etc/systemd/system/; \
		printf 'BACKUP_BUCKET=%s\nBACKUP_REGION=%s\nMETRIC_REGION=%s\n' $$bucket $(BACKUP_REGION) $(AWS_REGION) | sudo tee /etc/thirlwall-backup.env >/dev/null; \
		rm backup.sh restore.sh thirlwall-backup.service thirlwall-backup.timer; \
		sudo systemctl daemon-reload; sudo systemctl enable --now thirlwall-backup.timer"
	@$(MAKE) --no-print-directory backup-now

backup-now: ## Back up the production database now
	@set -e; ip=$$($(TF_OUTPUT) ec2_public_ip); \
	ssh -i $(SERVER_KEY) ec2-user@$$ip 'sudo systemctl reset-failed thirlwall-backup.service 2>/dev/null; sudo systemctl start thirlwall-backup.service; result=$$?; sudo journalctl -u thirlwall-backup -n 5 --no-pager -o cat; exit $$result'

backup-media: ## Copy existing photos to the backup (new ones are copied automatically)
	@set -e; bucket=$$($(TF_OUTPUT) media_backup_bucket); test -n "$$bucket"; \
	aws s3 sync s3://thirlwall-media "s3://$$bucket" --source-region $(AWS_REGION) --region $(BACKUP_REGION)

backup-alerts: ## Email someone when a nightly backup is missed (EMAIL required)
	@test -n "$(EMAIL)" || { echo "Usage: make backup-alerts EMAIL=you@example.com"; exit 1; }
	@set -e; topic=$$($(TF_OUTPUT) backup_alerts_topic_arn); \
	aws sns subscribe --topic-arn "$$topic" --protocol email --notification-endpoint "$(EMAIL)" --region $(AWS_REGION) >/dev/null; \
	echo "AWS has emailed $(EMAIL). Click the link in it to start getting alerts."

backup-status: ## Check that the database and photos are really backed up
	@set -e; media=$$($(TF_OUTPUT) media_backup_bucket); db=$$($(TF_OUTPUT) database_backup_bucket); topic=$$($(TF_OUTPUT) backup_alerts_topic_arn); \
	cd backend; poetry run python -m scripts.check_backups --region $(AWS_REGION) --backup-region $(BACKUP_REGION) \
		--media-bucket thirlwall-media --media-backup "$$media" --database-backup "$$db" --topic "$$topic"

backup-download: ## Download the latest database backup into backups/
	@set -e; umask 077; bucket=$$($(TF_OUTPUT) database_backup_bucket); mkdir -p backups; \
	key=$$(aws s3api list-objects-v2 --bucket "$$bucket" --prefix daily/ --region $(BACKUP_REGION) --query 'sort_by(Contents,&LastModified)[-1].Key' --output text); \
	aws s3 cp "s3://$$bucket/$$key" "backups/$${key##*/}" --region $(BACKUP_REGION); \
	ln -sf "$${key##*/}" backups/latest.dump

restore-test: backup-download ## Prove the latest backup works, in local Docker Postgres (needs `make db-up`)
	@set -e; pg="docker compose -f docker/docker-compose.yml exec -T postgres"; \
	$$pg dropdb -U thirlwall --if-exists thirlwall_restore_test; \
	$$pg createdb -U thirlwall thirlwall_restore_test; \
	$$pg pg_restore -U thirlwall --no-owner --exit-on-error -d thirlwall_restore_test < backups/latest.dump; \
	$$pg psql -U thirlwall -d thirlwall_restore_test -c "select (select count(*) from persons) as people, (select count(*) from users) as users, (select count(*) from media) as photos"; \
	$$pg dropdb -U thirlwall thirlwall_restore_test; \
	echo "The backup restores. Check those numbers look right."

restore-production: ## Replace the live database with a backup (FILE required)
	@test -f "$(FILE)" || { echo "Usage: make restore-production FILE=backups/latest.dump"; exit 1; }
	@printf 'This replaces the LIVE family database with %s.\nType restore to continue: ' "$(FILE)"; read -r answer; test "$$answer" = restore
	@set -e; ip=$$($(TF_OUTPUT) ec2_public_ip); \
	scp -i $(SERVER_KEY) "$(FILE)" ec2-user@$$ip:restore.dump; \
	scp -q -i $(SERVER_KEY) ops/backup/restore.sh ec2-user@$$ip:restore.sh; \
	ssh -i $(SERVER_KEY) ec2-user@$$ip 'sudo bash ~/restore.sh ~/restore.dump; result=$$?; rm -f ~/restore.dump ~/restore.sh; exit $$result'
