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
