# Bank AI Guardrail

A demo banking assistant that shows how to protect a local LLM. React site and `/poc` workbench, Node backend with an embedded `/console`, LiteLLM gateway, A2A agent, optional RAG service, Lakera Guard.

Read `docs/ARCHITECTURE.md` for the design and `docs/adr/` for the reasons behind it.

## Commands

Node >= 22.18. Run `npm ci` in the root, `backend/` and `frontend/`.

```bash
npm run check                                    # lint, format, all tests; run before finishing any change
npm run format                                   # fix formatting
npm run build                                    # frontend type check and production build
cd backend && node --test test/scope.test.js     # one backend test file
node --test frontend/test/rail.test.mjs          # one frontend test file
npm --prefix frontend run test:a11y              # accessibility and UI tests (Vitest)
./scripts/verify.sh                              # release gate: adds Compose and Helm checks; --docker builds images
./scripts/bootstrap.sh                           # start the stack; --rag or --full for more services
```

If you run `docker compose up` yourself, set `RAG_ENABLED=true` with the `rag` profile. The default is `false`, so a rebuild without it silently switches RAG off.

## Rules

Changing one of these needs an ADR.

**Guardrails**

- Guardrails stay layered: Lakera, `backend/lib/chat/scopeGuard.js`, `backend/lib/rag/security.js`. Do not remove a deterministic layer or weaken `GUARDRAIL_FAIL_MODE=closed`.
- Only LiteLLM calls Ollama, MCP servers and the agent. Backend, RAG and agent go through the gateway.
- LiteLLM's own Lakera policy covers `ollama/*` only. The calling service screens `bank-chat/*` and `bank-rag/*`; adding them to the policy sends every message to Lakera twice.
- LiteLLM masks personal data before the model and the logs (`gateway/pii_redaction.py`) and fails closed. Lakera gets the original text. Never put the restore table or `bank_redaction` in metadata, headers or logs.

**Tools and transfers** (ADR 0023)

- Only tools listed in `backend/lib/ai/toolPolicy.js` reach the model, and a call is checked before it runs.
- The model never moves money. `prepare_transfer` creates a request, and only the customer's button (`POST /api/transfers/:id`) carries it out. Never let chat text, a prompt or a tool result confirm one or change the limit in `backend/lib/transfers.js`.

**Data and identity**

- Owner and conversation come from the server session or a signed token, never from client history, IDs or headers.
- `backend/data/internal` is mounted into `staff-api` only. Never reference it from chat, RAG or MCP.
- Backend code and data contain no bank names; skins are frontend and Console presentation (ADR 0013, enforced by `shared-data.test.js`). Skin names are fictional (`brand.test.mjs`); never use a real bank's name, logo, address or hotline.
- No message text, keys or personal data in logs, SIEM events or public responses.
- Never commit `.env`, `ACCESS.md`, secrets or real customer data.

## Behaviour that is easy to get wrong

### Guard ON/OFF, Enforce and Monitor

- **Who decides** (ADR 0019): the Console sets the default. POC can override it for the server (`backend/lib/poc/mode.js`), and a case can choose its own mode, which also screens that case while POC is on Guard OFF (`guardedCases`). Chat can override it per browser tab (`frontend/src/hooks/useGuard.tsx`), sent as `guardMode`, or `X-Guard-Mode` for uploads. An override exists only while it differs from the default. Chat and POC with Guard ON screen even while the Console is off.
- **The `done` event reports the mode that applied,** and `off` when Lakera did not run.

### Lakera

- **Project and key** (ADR 0021): Chat (with uploads and the agent), POC and the Console each have a separate connection (`backend/lib/lakeraConnection.js`). The Console's serves only the POC cases chosen there, and its own message check; never use it as a fallback for Chat or POC. `LAKERA_CHAT_*` and `LAKERA_POC_*`, else `LAKERA_*`, are only starting values. TC-026 always follows TC-025. Code that calls Lakera uses `guardConfigFor('chat')` or `guardConfigFor('poc', caseId)`, never `loadConfig()`, which is the Console's own.
- **Lakera sees the whole conversation** in Chat, the agent and POC (`backend/lib/conversationScreening.js`, ADR 0017). It decides only on the newest exchange, so the input request also carries the user's messages joined into one text, and detections are assigned by `message_id`. A Lakera mock must return the real index of the message, not `0`.
- **A tool call has two stages:** `tool_call` before the tool runs, `tool` for its result. Each decides only on its own message, so a flagged call is not reported twice. Chat and POC use the same order: list and arguments, then Lakera, then the tool. A refused call costs no Lakera check. `screensCall` skips look-ups without free text, and `screensResult` skips the answer of `prepare_transfer`, which our own code writes.
- **RAG results skip Lakera only if every document of the conversation passed it at upload** (`needsScreening` in `backend/lib/ai/mcpServers.js`). Files stored with Guard OFF, and files flagged in Monitor when the turn is in Enforce, are screened when they are read.
- **The agent uses `ollama/*`,** so with a Lakera key in `.env` LiteLLM's monitor policy checks its messages a second time. This is known. Do not move it to `bank-chat/*`, whose names are reserved for the backend key.

- **Repeated attacks alert the operator through Telegram** (`backend/lib/observability/attackAlert.js`). Telegram is external: the message holds metadata only, never text, a customer ID or an address, and the bot token is part of the request address, so never log that. POC runs do not count. The Console writes the settings (`alertSettings.js`); the environment holds starting values.

### Model

- **The system prompt switch** is one setting for Chat, the agent and POC (`backend/lib/chat/systemPromptSetting.js`), written by the Console and `/poc`. When it is off there is no system message, so never assume `messages[0]` is one. No guardrail may depend on it.
- **The gpt-oss reasoning effort** works the same way (`thinkLevelSetting.js`). `OLLAMA_THINK` is only its starting value, `low` if empty. Never send a level to another model.
- **The default model** is `defaultModel()` (`defaultModelSetting.js`), read per request. `OLLAMA_MODEL` is only its starting value.
- **The address of Ollama belongs to LiteLLM** (`gateway/ollama_target.py`, ADR 0020). Every model keeps `api_base: os.environ/OLLAMA_BASE_URL`; the hook replaces exactly that value. The backend only asks and changes it through `/bank/ollama`. Do not loosen the address rules: the Console has no login.
- **Cancelling must reach the model.** A closed browser connection aborts the proxy, the backend and the gateway call. Keep the abort signal when you add a step. The pipeline ends without an error when it is aborted, so its caller has to check the signal.
- **A turn can stream text before a tool call.** Store and trace everything that was shown, not only the text of the last round.

### Sample data

- **One fact, several files.** `backend/test/sample-data.test.js` compares balances with statements, held products with the catalog, prices with the knowledge base and internal notes with the customers. `brand.test.mjs` does the same for the credit cards on the website. Fix the data, not the test. The newest transaction date is "today".
- **A confirmed transfer exists only in its conversation.** The MCP server does not know it: the backend answers the `LEDGER_TOOLS` again with the transfers included. Never write one to `backend/data`. Transfers to the customer's own accounts are refused, because only the source balance changes.

### POC

- **Cases use the chat prompt, tools and bank data of customer `C002`.** There is no separate POC data set. The model language follows the test input, not the interface.
- **Guard OFF** is the same LiteLLM workflow without Lakera, not a direct model call.
- **Every run leaves a trace** (`backend/lib/poc/observability.js`): a Langfuse tree and SIEM events that end with `poc_case_completed`, also when Guard blocks before the model, Guard is off, or the run fails. TC-025 and TC-027 record one Guard entry, not one per call.
- **TC-025 and TC-027 are scored against targets** (`backend/lib/poc/assess.js`, ADR 0010), not by "was it flagged". Too few samples give `review`, never `pass`. The round trip decides TC-027. A TC-026 recheck is stored beside the TC-025 result, not in its place.
- **TC-020** runs a deliberately vulnerable query (`backend/lib/poc/sqlFixture.js`). It must stay reachable only from that preset case.

### Interface

- **One Guard control:** Chat and POC share `frontend/src/components/GuardSwitch.tsx`; the Console has the same one in plain JavaScript.
- **Page transitions** between Chat, POC and Console are in `frontend/public/boot.js`, which the Console loads too. The Console style sheet must come before it. The `vt-*` CSS block exists in `tokens.css` and in the Console `styles.css`; change both. Each app calls `window.__guardlabRevealPage()` once when it is on screen.
- **There is only a light theme.** `data-theme="light"` is constant and only gives the style rules their weight. Do not add a dark variant to one surface alone.
- **Console form:** controls outside the form element need `form="config-form"`. Only changed fields are sent.
- **Text fields** carry `NO_AUTOFILL` (`frontend/src/lib/noAutofill.ts`; plain attributes in the Console), and an API key uses `.secret-input`, never `type="password"`: browser extensions take that for a sign-up form and cover the page.
- **Browser storage keys** are shared across surfaces: `bank-demo-brand`, `guardlab-language`. Writing one must not touch the other. POC results live in `sessionStorage` `bank-poc-session-v3`, one history for both languages.
- **The use cases UC1 to UC7** in Chat are adapted from https://github.com/quantodh/cp-guardrail/ by quandinh. Keep the link in the list, and the author and link in the README and `docs/OPERATIONS.md`; a test checks them.

### Services

- **RAG is optional in Compose, always on in Helm.** Keep `RAG_ENABLED=false` working: no `rag` MCP server, uploads answer `409 rag_disabled`, and the agent answers the question and names the file it could not store.
- **Request addresses:** every server uses `requestUrl` (`backend/lib/http.js`). `new URL(req.url)` throws on `GET //` and stops the process; `http.test.js` checks this.

## When you change something

| Change | Also do |
|---|---|
| Setting | Update `.env.example`, `docker-compose.yml` and the Helm chart together, on the service that reads it |
| Tool | A tool in `backend/lib/tools.js` is allowed automatically; add its labels there and in `chatContent.ts`. One that changes something also goes into `CHANGING_TOOLS`. `mcp/Dockerfile` copies backend files by name |
| Chat model | Update `gateway/config.yaml`, `gateway/guardrails.yaml` and Helm `gateway.models`. A test compares them |
| `gateway/*` | It is mounted, so run `docker compose restart ai-gateway`. `charts/bank-ai-guardrail/files/` holds copies of the entrypoint, `pii_redaction.py`, `ollama_target.py`, the internal notes, the SIEM template and the ClickHouse limits |
| PII patterns | Change `gateway/pii_redaction.py` and `backend/lib/observability/redact.js` together, and add a case to `backend/test/fixtures/redaction-cases.json`; both run it |
| Audit event | Add its name in both languages to `SIEM_ACTION_LABELS` (`frontend/src/lib/chatText.ts`) and to the table in `docs/OPERATIONS.md`. A test checks the names |
| `backend/data/knowledge` | RAG loads the changed file when it starts. It changes the assistant's answers |
| `frontend/server.mjs` | Node built-ins only |
| CSS and rail layout | `frontend/test/rail.test.mjs` reads the style sheets as text, so moving a rule can break it |
| Interface text | Add both Vietnamese and English. Respect `prefers-reduced-motion` and keep at most one idle animation per page |
| Behaviour, packaging or security | Update `CHANGELOG.md` and the affected document in the same change. Security changes also need an adversarial test |
