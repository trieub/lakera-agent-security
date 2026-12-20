# Bank AI Guardrail

Reference implementation of a guarded banking assistant: **AI Gateway** (LiteLLM), **MCP + A2A Gateways**, **RAG service**, **Lakera Guard** layered with deterministic scope/security controls, observability (Langfuse + Elastic SIEM), and a React chat + `/poc` evaluation workbench.

> **Release status (1.4.0):** release-candidate reference stack for internal/private-network use. `/console` and `/poc` have no built-in authentication and demo login is passwordless; expose them only behind an authenticated ingress/VPN. Production hardening checklist: [`docs/SECURITY.md`](docs/SECURITY.md). Not an official Blue website.

## Architecture at a Glance

```mermaid
flowchart LR
  U[Browser: Chat + /poc] --> FE[Frontend edge proxy<br/>Node.js static + API proxy]
  FE --> BE[Backend<br/>chat, console, POC]
  BE --> GW[LiteLLM AI/Agent/MCP Gateway]
  BE --> LK[Lakera Guard SaaS]
  BE --> RAG[RAG service]
  BE --> OBS[Langfuse / Elastic SIEM]
  GW --> OL[Ollama on host]
  GW --> MCP[MCP server]
  GW --> AG[bank-agent A2A]
  AG --> RAG
```

- **Single model boundary:** all model/MCP/A2A traffic goes through LiteLLM; only LiteLLM calls Ollama.
- **Layered guardrails:** Lakera Guard (input/tool/output) + deterministic scope guard + local RAG injection scanner. Demo bootstrap defaults screen input only and let chat continue if Lakera is unavailable; production should set `GUARDRAIL_FAIL_MODE=closed`, `GUARDRAIL_REQUIRE_ACTIVE=true` and enable output screening in `/console`. The chatbot settings panel lets users run chat guardrails in **Enforce** (block) or **Monitor** (warn and continue) mode per turn.
- **POC Workbench (`/poc`):** 50 built-in cases (38 executable, 12 vendor-evidence), Guardrails ON/OFF, full public dataset evaluation + organization traffic import (TC-025), tuning/Platform API policy comparison (TC-026), latency baseline (TC-027), streaming progress, execution transcript and JSON/CSV export.
- **Packaging:** Docker Compose for local/demo and Helm chart (`charts/bank-ai-guardrail`) for Kubernetes.

## Quick Start

```bash
cp .env.example .env
# Set LITELLM_MASTER_KEY, BANK_MCP_TOKEN_SECRET, STAFF_API_KEY and LAKERA_* (or configure Lakera at /console)
./scripts/bootstrap.sh
```

Open `http://localhost:8080` (chat), `http://localhost:8080/poc` (POC workbench), `http://localhost:8080/console/` (Guardrail Console). Configure Lakera Guard at `/console/` before running Guard ON cases.

| Surface | URL / Port | Exposure |
|---|---|---|
| Frontend (chat, `/poc`, proxied APIs) | `${APP_BIND}:${APP_PORT}` (default `127.0.0.1:8080`) | Entry point; set `APP_BIND=0.0.0.0` only behind a trusted proxy/network |
| Guardrail Console | `/console/` (embedded in backend) | Demo, no auth |
| POC API | `/poc/api/*` | Demo, no auth |
| Staff API | `127.0.0.1:${STAFF_PORT:-3002}` | Local, `X-Staff-Key` |
| LiteLLM UI / API | `127.0.0.1:${AI_GATEWAY_PORT:-4000}` | Local |
| Langfuse UI | `127.0.0.1:${LANGFUSE_PORT:-3005}` | Local (profile `observability`) |
| Elasticsearch / Kibana | `127.0.0.1:9200` / `127.0.0.1:5601` | Local (profile `siem`) |

Full configuration reference is `.env.example`; operational details are in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Verification

```bash
npm ci && npm ci --prefix backend && npm ci --prefix frontend
npm run lint
npm run format:check
npm run test:frontend      # Node >= 22.18 required (TypeScript type stripping)
# test:frontend also runs the Vitest + jsdom + axe-core accessibility suite
npm test                   # backend node:test suite
npm run build              # tsc --noEmit + vite build
./scripts/verify.sh        # full gate incl. compose/helm when available
```

Requires **Node.js >= 22.18** for repository tooling/tests; container images use `node:22-alpine`.

## Documentation

| Document | Purpose |
|---|---|
| [`docs/README.md`](docs/README.md) | Documentation register and reading paths |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | C4/arc42 architecture, runtime flows, quality and limitations |
| [`docs/API.md`](docs/API.md) | REST, NDJSON, MCP, A2A, console/POC/staff contracts |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Compose/Helm deployment, configuration, TLS, upgrades |
| [`docs/OPERATIONS.md`](docs/OPERATIONS.md) | Health, backup/restore, troubleshooting, incident runbooks |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Trust boundaries, controls, OWASP LLM Top 10 mapping, hardening |
| [`docs/POC.md`](docs/POC.md) | `/poc` workbench, 50-case catalog, TC-025/026/027, quotas |
| [`docs/CODING_STANDARDS.md`](docs/CODING_STANDARDS.md) | Engineering and review standards |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`CHANGELOG.md`](CHANGELOG.md) | Contribution workflow and release history |
| [`charts/bank-ai-guardrail/README.md`](charts/bank-ai-guardrail/README.md) | Helm chart reference |

## License

Proprietary — internal use only. See [`LICENSE`](LICENSE).
