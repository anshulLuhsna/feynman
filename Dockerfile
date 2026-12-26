# One container: the built UI, REST and the voice WebSocket on one origin.
FROM node:22-slim AS ui
WORKDIR /src
COPY . .
# The UI is optional, so the backend can be deployed before frontend/ lands.
RUN mkdir -p frontend/out && if [ -f frontend/package.json ]; then cd frontend && npm ci && npm run build; fi

FROM python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-cache
COPY backend backend
COPY --from=ui /src/frontend/out frontend/out
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1
# Sessions live in memory, so run exactly one worker.
CMD ["sh", "-c", "exec uvicorn backend.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1"]
