# Bank AI Guardrail

Bank AI Guardrail is a reference banking assistant that runs on a local large
language model (LLM). It shows how to protect the model with Lakera Guard and
deterministic controls, and how to measure whether that protection works.

> **Warning:** Don't expose this stack to the internet as is. The Console and
> the POC workbench have no login, and the demo sign-in has no password. Before
> you publish it, complete the
> [production hardening checklist](docs/SECURITY.md#production-hardening-checklist).

The current version is 1.6.0, a release candidate for private networks. For
changes made since that version, see the [changelog](CHANGELOG.md). All data is
sample data, and no real bank operates this site.

## Get started

### Before you begin

1. Install Docker with Compose v2.
2. Install [Ollama](https://ollama.com) on the Docker host or on
   [another machine](docs/DEPLOYMENT.md#run-ollama-on-another-machine).
3. Get an API key and a project ID from [Lakera](https://platform.lakera.ai).

### Start the stack

1. Download the default chat model:

   ```bash
   ollama pull gpt-oss:20b
   ```

2. Build and start the stack:

   ```bash
   ./scripts/bootstrap.sh
   ```

   The script creates `.env` with random secrets, starts the services, and
   writes the addresses and passwords to `ACCESS.md`.

3. Open `http://localhost:8080`. If you set `APP_PORT` in `.env`, use that port
   instead.
4. In the top bar of the chat page, click the key icon, enter the Lakera project
   ID and API key, and then click **Check and save**.
5. Open `/poc` and repeat the previous step. Chat and the POC workbench have
   separate connections.

To use one key for both, set `LAKERA_API_KEY` and `LAKERA_PROJECT_ID` in `.env`
before you start the stack.

### Choose which services to start

The default start leaves out the optional services so that the stack comes up
quickly. The following table lists the options:

| Command | Services |
|---|---|
| `./scripts/bootstrap.sh` | Core stack |
| `./scripts/bootstrap.sh --rag` | Core stack, document upload, and knowledge base |
| `./scripts/bootstrap.sh --full` | Everything in `--rag`, plus Langfuse, Elasticsearch, and Kibana |

Before you use `--rag` or `--full`, run `ollama pull bge-m3` to download the
embedding model. For all options, see
[Deploy with Docker Compose](docs/DEPLOYMENT.md#deploy-with-docker-compose).

## Features

The application has three pages:

- **Chat** (`/`): a demo bank website with an assistant. The assistant answers
  questions about products, rates, branches, the customer's own accounts, and
  uploaded documents, and prepares simulated transfers. The Demo icon opens
  [ready-made scenarios](docs/OPERATIONS.md#show-the-use-cases-in-chat) for
  seven use cases, UC1 to UC7.
- **POC workbench** (`/poc`): 50 test cases that you run with the guardrail on
  or off. 38 cases are executable and 12 are evidence checklists. The workbench
  also runs public attack datasets, measures latency, links every run to its
  trace, and exports results as CSV or JSON.
- **Guardrail Console** (`/console/`): the default guardrail policy of the whole
  system, the model and Ollama connection, the Telegram alert, a check for
  single messages, and the screening log.

The interface is available in Vietnamese and English. It has three skins of
fictional banks: Blue, Pink (skin ID `red`), and Green. A skin changes only the
appearance. The backend, data, and prompts are the same.

## How it works

The following diagram shows the path of a request:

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

The design has the following properties:

- **Single path to the models.** Only LiteLLM calls Ollama. Tools and agents
  also go through LiteLLM.
- **Layered guardrails.** Lakera Guard, a scope guard, and a document scanner
  check the content. The scope guard is deterministic and works without Lakera.
  The scanner also works if Lakera doesn't answer, but only reports if Lakera is
  off or isn't configured.
- **Controlled tools.** The model gets only the tools on an allowlist, and the
  backend checks each call before it runs. The model can prepare a transfer, but
  only the customer can confirm it.
- **Masked personal data.** LiteLLM masks personal data before it reaches the
  model and the logs. Lakera receives the original text.
- **Server-side ownership.** Every conversation and document belongs to a
  customer or a guest. The backend checks the owner on each request.
- **End-to-end tracing.** One trace ID connects the backend, LiteLLM, Langfuse,
  and the audit events.

The default settings favor an uninterrupted demo. The guardrail records
detections but doesn't block them (Monitor mode), doesn't screen answers, and
lets the chat continue when Lakera doesn't respond. For production settings, see
[Security](docs/SECURITY.md).

## Develop

You need Node.js 22.18 or later.

```bash
npm ci && npm ci --prefix backend && npm ci --prefix frontend
npm run check          # Lint, format check, and all tests
npm run build          # Type check and production build
./scripts/verify.sh    # Release gate, including Compose and Helm validation
```

The repository has the following structure:

| Path | Content |
|---|---|
| `backend/` | API, chat pipeline, guardrails, RAG service, A2A agent, staff API, Console, and sample data |
| `frontend/` | Bank website, POC workbench, and edge proxy |
| `mcp/` | MCP server for the bank tools |
| `gateway/` | LiteLLM configuration, masking of personal data, and the Ollama address |
| `docker-compose.yml` | Local deployment |
| `charts/` | Kubernetes deployment |
| `docs/` | Documentation and architecture decision records |

To propose a change, see [Contributing](CONTRIBUTING.md).

## Documentation

| Goal | Document |
|---|---|
| Understand the design | [Architecture](docs/ARCHITECTURE.md) and [architecture decisions](docs/adr/README.md) |
| Install, configure, or upgrade the stack | [Deployment](docs/DEPLOYMENT.md) and [Helm chart](charts/bank-ai-guardrail/README.md) |
| Run the stack day to day | [Operations](docs/OPERATIONS.md) |
| Review the controls or prepare for production | [Security](docs/SECURITY.md) |
| Evaluate the guardrail | [POC workbench](docs/POC.md) |
| Integrate with the API | [API reference](docs/API.md) |

## Credits

The use cases UC1 to UC7 are adapted from the demo console of
[quantodh/cp-guardrail](https://github.com/quantodh/cp-guardrail/) by
**quandinh**. The rights to the original work stay with its author.

The interface uses the [Inter](https://github.com/rsms/inter) font under the
[SIL Open Font License](frontend/public/fonts/inter/OFL.txt).

## License

This project is proprietary and is for internal evaluation and demonstration
only. See [LICENSE](LICENSE).
