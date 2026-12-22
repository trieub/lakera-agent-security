# ADR 0008 — Node.js Frontend Edge Proxy Sharing the Application Base Image

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Platform architecture team
- **Related:** `frontend/Dockerfile`, `frontend/server.mjs`, `frontend/test/server.test.mjs`, `docker-compose.yml`, `charts/bank-ai-guardrail`, `scripts/build-images.sh`

## Context

The frontend container previously used `nginx:1.27-alpine` as its runtime stage. In environments where Docker Hub (`registry-1.docker.io`) is unreachable or blocked by DNS/proxy policy, `docker compose build` failed with:

```
failed to resolve source metadata for docker.io/library/nginx:1.27-alpine: dial tcp: lookup registry-1.docker.io: no such host
```

The backend, RAG service, A2A agent, MCP server, console, staff API, and setup job already share `node:22-alpine`. Requiring a second third-party base image solely for static serving + reverse proxying added an avoidable external dependency and an extra image to mirror/preload in air-gapped environments.

## Decision

1. Replace the nginx runtime stage with a small **Node.js edge server** (`frontend/server.mjs`) using only Node built-ins; the frontend image now builds and runs from the same configurable `NODE_IMAGE` (`ARG NODE_IMAGE=node:22-alpine`) as all other application services.
2. Feature parity for the edge proxy (current implementation also includes later hardening):
   - static SPA serving with SPA fallback, MIME types, Brotli/gzip compression (files written at build time by `precompress.mjs`, compressed in memory when missing), ETag/304 revalidation, immutable `/assets/*` caching, route preload hints, `index.html` no-cache, path-traversal protection;
   - security headers and CSP matching the previous nginx configuration on every response, optional HSTS (`ENABLE_HSTS`);
   - streaming reverse proxy for `/api/*`, `/console/*` and `/poc/api/*` (including NDJSON chat/upload streams) with no request/response buffering, `X-Real-IP`/`X-Forwarded-For` propagation, client-abort propagation, upstream timeout, and 8 MB `Content-Length` limit returning clean `413`; optional per-IP rate limit and HTTP Basic auth for `/console` + `/poc` (`ADMIN_BASIC_AUTH`);
   - `/healthz` endpoint, non-root `node` user, configurable `PORT` (default `8080`), `BACKEND_URL`, `MAX_UPLOAD_BYTES`, `PROXY_TIMEOUT_MS`, `RATE_LIMIT_PER_MINUTE`;
   - graceful SIGTERM/SIGINT shutdown.
3. Parameterize base images for all application Dockerfiles (`NODE_IMAGE`) and wire through Compose build args, `scripts/build-images.sh`, `scripts/bootstrap.sh`, and `.env.example`; document private-registry/mirror/offline usage.
4. Helm frontend Deployment runs the same image on container port 8080 with `/healthz` probes; the nginx ConfigMap/mount and Service targetPort are updated; `frontendProxy.maxUploadBytes` value added.
5. Remove `frontend/nginx.conf` and add automated tests for static serving, headers, API proxying/streaming, and oversized request handling (`frontend/test/server.test.mjs`).

## Consequences

**Positive**

- Only one Node base image is required to build all application images; the Docker Hub nginx dependency is eliminated.
- `NODE_IMAGE` can point to a private registry, approved mirror, or preloaded local tag for restricted/air-gapped environments.
- Security headers/upload limits are enforced in code and covered by unit tests instead of only declarative nginx config.
- Frontend container runs as non-root on unprivileged port 8080.

**Negative / trade-offs**

- The edge proxy is custom application code and must be maintained/tested (mitigated by focused tests and shared eslint/prettier gates).
- Advanced nginx features (HTTP/2, complex rewrite rules, upstream health checks) are not implemented; production clusters should terminate TLS/routing at Ingress or a dedicated reverse proxy/load balancer.
- `client_max_body_size` equivalent for chunked bodies without `Content-Length` relies on backend request limits (5 MB); proxy rejects declared `Content-Length` over 8 MB early.

## Alternatives Considered

- **Keep nginx image and require mirror/preload:** smaller code change but preserves the exact failure mode on environments without Docker Hub access and requires two base images everywhere.
- **Prebuilt `dist/` served by backend:** removes a container but couples static frontend deployment/release cadence to backend and weakens edge isolation.
- **Caddy/Traefik runtime image:** same extra-base-image problem as nginx.
