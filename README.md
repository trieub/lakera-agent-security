# Bank AI Guardrail

A reference banking assistant that shows how to protect a local LLM with **Lakera Guard** and deterministic controls, and how to prove that the protection works.

> **Status: 1.6.0, release candidate for private networks.** `/console` and `/poc` have no login, and the demo customer sign-in has no password. Complete the [hardening checklist](docs/SECURITY.md#5-production-hardening-checklist) before exposing the stack to the Internet. All data is sample data and no real bank operates this site. Changes made since 1.6.0 are listed in the [changelog](CHANGELOG.md).

## Quick start

You need Docker with Compose v2, and [Ollama](https://ollama.com) running on the host or on [another machine](docs/DEPLOYMENT.md#ollama-on-another-machine).

```bash
ollama pull gpt-oss:20b     # default chat model
./scripts/bootstrap.sh      # creates .env with random secrets, builds, starts, writes ACCESS.md
```

1. Open `http://localhost:8080`, or the `APP_PORT` you set in `.env`.
2. Enter your Lakera API key and project ID behind the key icon of the chat, then choose **Check and save**. Do the same in `/poc` before you run test cases. To use one key for everything, set `LAKERA_API_KEY` and `LAKERA_PROJECT_ID` in `.env` instead.
3. Ask a question in the chat, or run the test cases in `/poc`.

The default start leaves out document upload, the knowledge base, tracing and the SIEM so that it comes up quickly. Choose what to add:

| Command | Starts |
|---|---|
| `./scripts/bootstrap.sh` | Core stack |
| `./scripts/bootstrap.sh --rag` | Core and RAG: document upload and knowledge base. Run `ollama pull bge-m3` first |
| `./scripts/bootstrap.sh --full` | Core, RAG, Langfuse, Elasticsearch and Kibana |

All options, including `--reset`, are described in [Deployment](docs/DEPLOYMENT.md#3-docker-compose).

## What you get

| Surface | Route | Purpose |
|---|---|---|
| Customer chat | `/` | Demo bank site with an assistant for products, rates, branches, the customer's own accounts, simulated transfers and uploaded documents. The Demo icon in its title bar lists [use cases UC1 to UC7](docs/OPERATIONS.md#show-the-use-cases-in-chat) with ready-made scenarios |
| POC workbench | `/poc` | 50 test cases (38 executable, 12 evidence checklists) to run with the guardrail on or off, public attack datasets, latency measurement, a trace per run in Langfuse and Elastic, CSV and JSON export |
| Guardrail Console | `/console/` | Default policy of the whole system, model and Ollama connection, single-message check, screening log |

The same icons link the three surfaces, switch Guard ON or OFF, set the display options and restore the defaults. The interface comes in Vietnamese and English and in three skins of fictional banks: Blue, Pink (skin ID `red`) and Green. Skins change only the look. The backend, data and prompts are shared.

## How it works

```mermaid
flowchart LR
  U["Browser"] --> FE["Edge proxy"]
  FE --> BE["Backend"]
  BE --> LK["Lakera Guard<br/>(SaaS)"]
  BE --> GW["LiteLLM<br/>AI · MCP · Agent Gateway"]
  BE --> RAG["RAG service<br/>(optional)"]
  BE -.-> OBS["Langfuse · Elasticsearch<br/>(optional)"]
  GW --> OL["Ollama"]
  GW --> MCP["MCP server<br/>bank tools"]
  GW --> AG["A2A agent"]
  GW --> RAG
```

- **One path to the models.** Only LiteLLM talks to Ollama. Tools and agents go through it too.
- **Layered guardrails.** Lakera Guard, a scope guard and a document scanner. The last two are deterministic and keep working when Lakera is down.
- **Tools under control.** The model gets only tools on a list, and a call is checked before it runs. It can prepare a transfer, but only the customer can confirm it, within a fixed limit.
- **Personal data is masked** by LiteLLM before the model and the logs see it. Lakera receives the original text.
- **Server-owned state.** Every conversation and document belongs to a customer or guest, and ownership is checked on each request.
- **Traceable.** One trace ID links the backend, LiteLLM, Langfuse and the SIEM, for chat turns and POC runs alike.

The defaults favour an uninterrupted demo: Lakera's detections are recorded instead of blocked (Monitor), answers are not screened, and chat continues when Lakera does not respond. The Console changes this for the whole system, and Chat and POC can choose their own. [Security](docs/SECURITY.md) explains what to change for production.

## Development

Requires Node.js 22.18 or later.

```bash
npm ci && npm ci --prefix backend && npm ci --prefix frontend
npm run check          # lint, format, all tests
npm run build          # type check and production build
./scripts/verify.sh    # release gate: the above plus Compose and Helm validation
```

| Path | Content |
|---|---|
| `backend/` | API, chat pipeline, guardrails, RAG service, A2A agent, staff API, Console UI, sample data |
| `frontend/` | Customer site, POC workbench, edge proxy |
| `mcp/` | Bank tools served over MCP |
| `gateway/` | LiteLLM configuration, masking of personal data, address of Ollama |
| `docker-compose.yml`, `charts/` | Local and Kubernetes deployment |
| `docs/` | Documentation and architecture decisions |

## Documentation

| Goal | Read |
|---|---|
| Understand the design | [Architecture](docs/ARCHITECTURE.md), [decisions](docs/adr/README.md) |
| Install, configure, upgrade | [Deployment](docs/DEPLOYMENT.md), [Helm chart](charts/bank-ai-guardrail/README.md) |
| Run it day to day | [Operations](docs/OPERATIONS.md) |
| Review controls, prepare production | [Security](docs/SECURITY.md) |
| Evaluate the guardrail | [POC workbench](docs/POC.md) |
| Integrate | [API](docs/API.md) |
| Change the code | [Contributing](CONTRIBUTING.md), [coding standards](docs/CODING_STANDARDS.md) |

## Credits

The use cases UC1 to UC7 in the assistant are adapted from the demo console of [quantodh/cp-guardrail](https://github.com/quantodh/cp-guardrail/) by **quandinh**. The rights to the original work stay with its author.

The interface uses the [Inter](https://github.com/rsms/inter) font under the [SIL Open Font License](frontend/public/fonts/inter/OFL.txt).

## License

Proprietary, for internal evaluation and demonstration only. See [LICENSE](LICENSE).
