# Architecture Decision Records (ADR)

This directory records architecturally significant decisions for **Bank AI Guardrail** using the Nygard/MADR format:

- **Status:** Proposed / Accepted / Superseded / Deprecated
- **Context:** forces, constraints, and problem statement
- **Decision:** chosen approach
- **Consequences:** positive, negative, and follow-up implications
- **Alternatives:** options considered and why rejected

## ADR Index

| ADR | Title | Status |
|---|---|---|
| [0001](0001-litellm-unified-gateway.md) | Use LiteLLM as unified AI, Agent, and MCP Gateway | Accepted |
| [0002](0002-dedicated-rag-service.md) | Dedicated RAG service with file vector store and MCP/REST split | Accepted |
| [0003](0003-layered-guardrails.md) | Layered guardrails: Lakera + deterministic scope guard + local RAG scanner | Accepted |
| [0004](0004-guest-capability-isolation.md) | Guest capability (`X-Guest-Id`) for conversation isolation | Accepted |
| [0005](0005-shared-pipeline-a2a-agent.md) | Shared chat pipeline for the internal A2A agent | Accepted |
| [0006](0006-file-based-demo-storage.md) | File-based conversation and vector storage for demo scope | Accepted (scale caveat) |
| [0007](0007-dual-packaging-compose-helm.md) | Dual packaging: Docker Compose bootstrap + Helm chart (fast-start core profile default) | Accepted |
| [0008](0008-node-frontend-edge-proxy.md) | Node.js frontend edge proxy sharing the application base image | Accepted |
| [0009](0009-console-embedded-under-console-path.md) | Embed Guardrail Console under `/console` in backend (no separate service/port) | Accepted |
| [0010](0010-poc-dashboard-guardrails-on-off.md) | Guardrails POC Workbench at `/poc` (React SPA + backend API) with ON/OFF modes | Accepted (amended by 0011, 0013; addendum 2026-12-22) |
| [0011](0011-poc-session-ux-and-lean-delivery.md) | Session-only POC evidence, single executed-lane execution path, and lean frontend/backend delivery | Accepted |
| [0012](0012-guardrail-demo-defaults-and-console-key-overwrite.md) | Demo guardrail bootstrap defaults (input-only, continue on Guard outage) and Console key overwrite | Accepted (addenda: Chat-local Enforce/Monitor switch; uploads follow it) |
| [0013](0013-shared-backend-neutral-data.md) | One backend and one neutral data set for every skin | Accepted |
| [0014](0014-optional-rag-in-compose.md) | Optional RAG in the Compose startup (minimal without RAG; `--rag`/`--full`) | Accepted |

## Creating a New ADR

1. Copy the next number (`0015-...`).
2. Keep the filename kebab-case and descriptive.
3. Link it from this index.
4. Update affected docs (`ARCHITECTURE.md`, `API.md`, `SECURITY.md`, `DEPLOYMENT.md`) and `CHANGELOG.md`.
