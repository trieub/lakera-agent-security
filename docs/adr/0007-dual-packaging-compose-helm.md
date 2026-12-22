# ADR 0007 — Dual Packaging: Docker Compose Bootstrap + Helm Chart

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Platform / DevOps team
- **Related:** `docker-compose.yml`, `scripts/bootstrap.sh`, `scripts/verify.sh`, `scripts/build-images.sh`, `charts/bank-ai-guardrail`

## Context

The system must be reproducible for local demos/single-host deployments and for Kubernetes environments, with consistent configuration, secret handling, image builds, and post-deploy setup (LiteLLM keys, agent binding, Langfuse init, SIEM setup).

## Decision

Maintain two packaging paths sharing the same application images and setup logic:

1. **Docker Compose:** `./scripts/bootstrap.sh` creates `.env` secrets, validates config, builds/starts the stack, runs idempotent `setup` container, and recreates key-consuming services. The frontend Node.js edge proxy (shared across Compose and Helm) provides equivalent security headers/CSP and upload limits in both environments.
2. **Helm chart (`charts/bank-ai-guardrail`, v1.6.0):** Deployments/StatefulSets, Services, ConfigMaps, Secret generation/lookup, PVCs, optional Ingress/admin Ingress, and post-install/post-upgrade Setup Job with minimal RBAC (patch chart Secret + rollout backend/bank-agent/rag-service).
3. **Release gate:** `scripts/verify.sh` validates shell/Node syntax, backend + frontend test suites, frontend production build, `docker compose config`, `helm lint/template`; `--docker` builds the three release images (`backend`, `frontend`, `mcp-server`; backend image shared by RAG/agent/console/staff/setup).

## Consequences

**Positive**

- Identical runtime behavior (same images/config generation) across Compose and Kubernetes.
- One shared setup implementation avoids drift in key permissions, agent binding, and SIEM setup.
- Repeatable pre-ship verification and versioned Helm chart.

**Negative / trade-offs**

- Two environment configuration surfaces (`.env` vs Helm `values.yaml`) require documentation discipline.
- `backend` image includes RAG dependencies/data (`pdfjs-dist`, knowledge base) increasing image size slightly for non-RAG roles (about 3 MB of dependencies after trimming). Compose builds it once and shares it between the five backend roles.
- Demo-specific differences remain (e.g., host port binding vs Ingress, RWO PVC caveat).

## Alternatives Considered

- **Helm only:** poor local developer experience and heavier local footprint.
- **Compose only:** insufficient for Kubernetes production environments and standard Helm ecosystem practices.
- **Operator/CRD:** unnecessary complexity for a reference implementation of this scope.


### Addendum — Fast-start core Compose profile (default) and component boundaries

- **Context:** the full local stack starts 16 application/observability services (Langfuse web+worker+Postgres+ClickHouse+Redis+MinIO, Elasticsearch, Kibana, plus core chat/gateway/RAG/MCP/agent/backend/frontend/staff). Most POC/chat demos do not need traces/SIEM and the setup container previously blocked on Langfuse/Elastic readiness.
- **Decision:** Langfuse services carry Compose profile `observability`; Elasticsearch/Kibana carry profile `siem`. `./scripts/bootstrap.sh` defaults to **core/fast mode** (8 services, setup limited to LiteLLM keys + `ACCESS.md`; Langfuse and SIEM are switched off unless their services are already running); `./scripts/bootstrap.sh --full` activates both profiles and full setup. Helm keeps the full stack (operators choose replicas/resources). Backend tracing/SIEM probes short-circuit when disabled.
- **Component consolidation assessment (proposal, not enabled):**
  - **Eligible later:** merge the Node `frontend` edge proxy into the backend HTTP server (serve SPA/static + proxy headers from one process) to remove one container/hop; requires preserving CSP/asset caching/SPA fallback and superseding ADR 0008.
  - **Keep separate:** `staff-api` (internal notes mount and `X-Staff-Key` boundary — never mount internal notes into backend), `rag-service` (embedding/vector store isolation), `bank-agent` (A2A boundary), `mcp-server` (tool execution boundary), `ai-gateway` + `litellm-postgres` (policy/key control plane), and optional Langfuse/SIEM (now opt-in profiles).
- **Consequences:** default local startup is significantly faster and lighter; observability/SIEM remain one flag away (`--full`) and unchanged in Helm; security boundaries remain intact.
