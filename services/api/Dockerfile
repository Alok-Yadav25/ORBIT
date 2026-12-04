FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends build-essential && rm -rf /var/lib/apt/lists/*

COPY services/api/pyproject.toml /app/services/api/pyproject.toml
COPY services/api/app /app/services/api/app
COPY services/api/migrations /app/services/api/migrations
COPY services/api/alembic.ini /app/services/api/alembic.ini
COPY fixtures /app/fixtures
COPY scripts/seed_local_db.py /app/scripts/seed_local_db.py

RUN pip install --no-cache-dir -e /app/services/api

WORKDIR /app/services/api
EXPOSE 8000

CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
