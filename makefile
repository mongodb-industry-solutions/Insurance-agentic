build:
	docker-compose up --build -d

start: 
	docker-compose start

stop:
	docker-compose stop

clean:
	docker-compose down --rmi all -v

install_uv:
	pipx install uv

backend_install:
	cd backend && uv sync

backend_update:
	cd backend && uv lock --upgrade && uv sync

backend_run:
	cd backend && uv run uvicorn main:app --reload --port 8080

# Local development (run each in its own terminal)
.PHONY: backend frontend

# API on http://localhost:8080 (the frontend proxies to this by default)
backend:
	cd backend && uv run uvicorn main:app --reload --port 8080

# UI on http://localhost:3000 against the real backend. Mock mode: make frontend DEMO_MOCK=1
frontend:
	cd frontend && npm install && NEXT_PUBLIC_DEMO_MOCK=$(DEMO_MOCK) npx next dev -p 3000
