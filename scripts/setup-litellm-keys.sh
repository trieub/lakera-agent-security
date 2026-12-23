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
# Giữ nguyên các phần tuỳ chọn đang chạy: Compose mặc định tắt RAG, bật Langfuse/SIEM bất kể service có chạy hay không.
RUNNING="$("${COMPOSE[@]}" --profile rag --profile observability --profile siem ps --status running --services)"
SERVICES=(backend bank-agent)
export RAG_ENABLED=false
case "$RUNNING" in *rag-service*) RAG_ENABLED=true; SERVICES+=(rag-service) ;; esac
case "$RUNNING" in *langfuse-web*) ;; *) export LANGFUSE_TRACING=false ;; esac
case "$RUNNING" in *elasticsearch*) ;; *) export SIEM_ENABLED=false ;; esac
"${COMPOSE[@]}" --profile tools build setup >/dev/null
"${COMPOSE[@]}" --profile tools run --rm --no-deps setup node setup.js --only=litellm
"${COMPOSE[@]}" up -d --force-recreate --wait --wait-timeout 180 "${SERVICES[@]}" >/dev/null
echo "Đã cập nhật virtual key và recreate: ${SERVICES[*]}."
