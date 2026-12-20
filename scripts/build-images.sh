#!/usr/bin/env bash
# Build 3 application images for Docker Compose or Helm chart.
# Cách dùng: ./scripts/build-images.sh [registry] [tag]
#   ./scripts/build-images.sh                          # bank-ai-guardrail : latest
#   ./scripts/build-images.sh registry.example.com/bank v1.0.0
# Base image override (mirror/private registry/preloaded local tag):
#   NODE_IMAGE=registry.example.com/library/node:22-alpine ./scripts/build-images.sh registry.example.com/bank 1.0.0
# Sau khi build có thể push:
#   docker push <registry>/backend:<tag> <registry>/frontend:<tag> <registry>/mcp-server:<tag>
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"
REGISTRY="${1:-bank-ai-guardrail}"
TAG="${2:-latest}"
NODE_IMAGE="${NODE_IMAGE:-node:22-alpine}"

echo "→ Base Node image: ${NODE_IMAGE}"
LOG_DIR="$(mktemp -d)"
trap 'rm -rf "$LOG_DIR"' EXIT

# Ba image độc lập có thể build song song (Docker/ BuildKit tự chia sẻ cache layer).
echo "→ Build ${REGISTRY}/backend:${TAG}"
docker build --build-arg "NODE_IMAGE=${NODE_IMAGE}" -t "${REGISTRY}/backend:${TAG}" ./backend >"$LOG_DIR/backend.log" 2>&1 &
P_BACKEND=$!
echo "→ Build ${REGISTRY}/frontend:${TAG}"
docker build --build-arg "NODE_IMAGE=${NODE_IMAGE}" -t "${REGISTRY}/frontend:${TAG}" ./frontend >"$LOG_DIR/frontend.log" 2>&1 &
P_FRONTEND=$!
echo "→ Build ${REGISTRY}/mcp-server:${TAG}"
docker build --build-arg "NODE_IMAGE=${NODE_IMAGE}" -f mcp/Dockerfile -t "${REGISTRY}/mcp-server:${TAG}" . \
  >"$LOG_DIR/mcp-server.log" 2>&1 &
P_MCP=$!

STATUS=0
wait "$P_BACKEND" || STATUS=1
wait "$P_FRONTEND" || STATUS=1
wait "$P_MCP" || STATUS=1
for name in backend frontend mcp-server; do
  echo "── ${name} ──"
  cat "$LOG_DIR/${name}.log"
done
if [ "$STATUS" -ne 0 ]; then
  echo "✗ Build image thất bại." >&2
  exit "$STATUS"
fi

cat <<EOF
Đã build xong:
  ${REGISTRY}/backend:${TAG}
  ${REGISTRY}/frontend:${TAG}
  ${REGISTRY}/mcp-server:${TAG}

Nếu dùng Helm chart:
  helm upgrade --install bank charts/bank-ai-guardrail \\
    --set images.backend.repository=${REGISTRY}/backend --set images.backend.tag=${TAG} \\
    --set images.frontend.repository=${REGISTRY}/frontend --set images.frontend.tag=${TAG} \\
    --set images.mcpServer.repository=${REGISTRY}/mcp-server --set images.mcpServer.tag=${TAG}
EOF
