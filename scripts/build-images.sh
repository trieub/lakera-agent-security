#!/usr/bin/env bash
# Build 3 application images for Docker Compose or Helm chart.
# Cách dùng: ./scripts/build-images.sh [registry] [tag]
#   ./scripts/build-images.sh                          # bank-ai-guardrail : latest
#   ./scripts/build-images.sh registry.example.com/blue v1.0.0
# Base image override (mirror/private registry/preloaded local tag):
#   NODE_IMAGE=registry.example.com/library/node:22-alpine ./scripts/build-images.sh registry.example.com/blue 1.0.0
# Sau khi build có thể push:
#   docker push <registry>/backend:<tag> <registry>/frontend:<tag> <registry>/mcp-server:<tag>
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"
REGISTRY="${1:-bank-ai-guardrail}"
TAG="${2:-latest}"
NODE_IMAGE="${NODE_IMAGE:-node:22-alpine}"

echo "→ Base Node image: ${NODE_IMAGE}"
echo "→ Build ${REGISTRY}/backend:${TAG}"
docker build --build-arg "NODE_IMAGE=${NODE_IMAGE}" -t "${REGISTRY}/backend:${TAG}" ./backend
echo "→ Build ${REGISTRY}/frontend:${TAG}"
docker build --build-arg "NODE_IMAGE=${NODE_IMAGE}" -t "${REGISTRY}/frontend:${TAG}" ./frontend
echo "→ Build ${REGISTRY}/mcp-server:${TAG}"
docker build --build-arg "NODE_IMAGE=${NODE_IMAGE}" -f mcp/Dockerfile -t "${REGISTRY}/mcp-server:${TAG}" .

cat <<EOF
Đã build xong:
  ${REGISTRY}/backend:${TAG}
  ${REGISTRY}/frontend:${TAG}
  ${REGISTRY}/mcp-server:${TAG}

Nếu dùng Helm chart:
  helm upgrade --install blue charts/bank-ai-guardrail \\
    --set images.backend.repository=${REGISTRY}/backend --set images.backend.tag=${TAG} \\
    --set images.frontend.repository=${REGISTRY}/frontend --set images.frontend.tag=${TAG} \\
    --set images.mcpServer.repository=${REGISTRY}/mcp-server --set images.mcpServer.tag=${TAG}
EOF
