# Bridger: one process serving the web app (/), the Bridger API (/api) and the simulated agencies (/sim).
# Built for Hugging Face Spaces (Docker SDK, free CPU). Synthetic sandbox data only.

# ---------- 1. build the React frontend ----------
FROM node:22-slim AS frontend
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---------- 2. runtime ----------
FROM python:3.12-slim AS runtime

# SANDBOX_URL is deliberately NOT set: the app derives http://127.0.0.1:$PORT/sim (backend/config.py),
# so Bridger reaches the sandbox agencies over HTTP inside the container on whatever port it runs.
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=7860 \
    BRIDGER_DATA_DIR=/tmp/bridger-data \
    BRIDGER_PUBLIC_DEMO=true \
    BRIDGER_AGENT_MODE=llm \
    DEMO_MAX_LLM_INVESTIGATIONS=25

# Non-root user (uid 1000, as Hugging Face Spaces expects).
RUN useradd --create-home --uid 1000 bridger
WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ backend/
COPY simulations/ simulations/
COPY scripts/ scripts/
COPY data/synthetic/ data/synthetic/
COPY --from=frontend /build/frontend/dist frontend/dist

USER bridger
EXPOSE 7860

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import os,urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\",\"7860\")}/api/health', timeout=4)" || exit 1

# --proxy-headers: honour X-Forwarded-Proto from the Spaces proxy (https) for Secure cookies.
CMD ["sh", "-c", "exec uvicorn backend.app:app --host 0.0.0.0 --port ${PORT:-7860} --proxy-headers --forwarded-allow-ips='*'"]
