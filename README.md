# Bank AI Guardrail

A reference implementation of a guarded banking assistant. It shows how to put **Lakera Guard** and deterministic controls around a local LLM, and how to prove that they work.

> **Status: 1.5.0, release candidate for internal, private-network use.** `/console` and `/poc` have no login of their own and the demo customer sign-in has no password. Do not expose the stack to the Internet before completing the [hardening checklist](docs/SECURITY.md#5-production-hardening-checklist). All data is sample data; this is not the website of any real bank.

## What is inside

| Surface | Route | Purpose |
|---|---|---|
| Customer chat | `/` | Demo bank website with the AI assistant: products, rates, branches, own accounts, questions about uploaded documents |
| POC workbench | `/poc` | 50 test cases (38 executable, 12 evidence checklists) run with and without the guardrail, public attack datasets, latency baseline, CSV/JSON export |
| Guardrail Console | `/console/` | Lakera connection, policy, quick check and audit log |

The interface ships with three bank skins. Backend, data, prompts and knowledge base are shared and brand-neutral.

## Architecture

```mermaid
flowchart LR
  U["Browser<br/>Chat · POC · Console"] --> FE["Edge proxy<br/>static files + API"]
  FE --> BE["Backend"]
  BE --> LK["Lakera Guard<br/>(SaaS)"]
  BE --> GW["LiteLLM<br/>AI · MCP · Agent Gateway"]
  BE --> RAG["RAG service"]
  BE --> OBS["Langfuse · Elastic SIEM"]
  GW --> OL["Ollama on host"]
  GW --> MCP["MCP server"]
  GW --> AG["A2A agent"]
  RAG --> GW
```

- **One path to the models.** Only LiteLLM talks to Ollama; models, tools and agents all go through it.
- **Layered guardrails.** Lakera Guard, a deterministic scope guard and a local scanner for documents. The last two keep working when Lakera is down.
- **Server-owned state.** Conversations and documents belong to a customer or guest and are checked on every request; client history is never trusted.
- **Traceable.** One trace ID links backend, LiteLLM, Langfuse and the SIEM.

Details: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Quick start

Requirements: Docker with Compose v2, and [Ollama](https://ollama.com) on the host.

```bash
ollama pull gpt-oss:20b      # default chat model
ollama pull bge-m3           # embeddings
./scripts/bootstrap.sh       # creates .env with random secrets, builds, starts, writes ACCESS.md
```

| Option | Effect |
|---|---|
| `--full` | Also start Langfuse and Elasticsearch/Kibana |
| `--reset` | Start clean: delete saved settings, logs, conversations and uploads |
| `--init-env-only` | Only create or complete `.env` |

Then open `http://localhost:8080` (or your `APP_PORT`), enter the Lakera API key and project ID in `/console/`, and run the cases in `/poc`. Other chat models: `qwen3.8:27b`, `qwen3.5:9b`.

The demo defaults favour uninterrupted demos: only input is screened and chat continues if Lakera is unavailable. For production set `GUARDRAIL_FAIL_MODE=closed`, `GUARDRAIL_REQUIRE_ACTIVE=true` and `ADMIN_BASIC_AUTH`, and enable output screening.

## Development

Requires Node.js 22.18 or later.

```bash
npm ci && npm ci --prefix backend && npm ci --prefix frontend
npm run check          # lint, format, backend and frontend tests
npm run build          # type check and production build
./scripts/verify.sh    # release gate, adds Compose and Helm validation (--docker builds the images)
```

| Path | Content |
|---|---|
| `backend/` | API, chat pipeline, guardrails, RAG service, A2A agent, staff API, Console UI |
| `frontend/` | React site and POC workbench, Node edge proxy |
| `mcp/` · `gateway/` | Banking tools · LiteLLM configuration |
| `charts/` · `docker-compose.yml` | Kubernetes · local deployment |
| `docs/` | Documentation and architecture decisions |

## Documentation

| Read this | To |
|---|---|
| [Architecture](docs/ARCHITECTURE.md) · [Decisions](docs/adr/README.md) | Understand the design and why |
| [Deployment](docs/DEPLOYMENT.md) · [Helm chart](charts/bank-ai-guardrail/README.md) | Install, configure, upgrade |
| [Operations](docs/OPERATIONS.md) | Monitor, back up, reset, troubleshoot |
| [Security](docs/SECURITY.md) | Review controls and harden for production |
| [POC workbench](docs/POC.md) | Run and interpret the evaluation |
| [API](docs/API.md) | Integrate |
| [Contributing](CONTRIBUTING.md) · [Coding standards](docs/CODING_STANDARDS.md) · [Changelog](CHANGELOG.md) | Change the code |

## License

Proprietary, internal use only. See [`LICENSE`](LICENSE).
