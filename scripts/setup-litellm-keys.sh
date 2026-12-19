#!/usr/bin/env bash
# Tạo/cập nhật virtual key LiteLLM (bank-backend, bank-agent) qua setup container.
# Không cần python/curl/node trên host; yêu cầu stack đang chạy (docker compose up).
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"
if [ ! -f .env ]; then
  echo "Chưa có .env — chạy ./scripts/bootstrap.sh trước." >&2
  exit 1
fi
if docker compose version >/dev/null 2>&1; then
  COMPOSE=(docker compose)
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE=(docker-compose)
else
  echo "Cần Docker Compose." >&2
  exit 1
fi
"${COMPOSE[@]}" --profile tools build setup >/dev/null
"${COMPOSE[@]}" --profile tools run --rm --no-deps setup node setup.js --only=litellm
"${COMPOSE[@]}" up -d --force-recreate --wait --wait-timeout 180 backend bank-agent rag-service >/dev/null
echo "Đã cập nhật virtual key và recreate backend/bank-agent/rag-service."
