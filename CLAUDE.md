# Bank AI Guardrail

A demo banking assistant that shows how to protect a local LLM. It has a React
site with a `/poc` workbench, a Node.js backend with an embedded `/console`, a
LiteLLM gateway, an A2A agent, an optional RAG service, and Lakera Guard.

Before you change the design, read `docs/ARCHITECTURE.md`. For the reasons
behind it, read `docs/adr/`.

## Commands

You need Node.js 22.18 or later. Run `npm ci` in the root, `backend/`, and
`frontend/`.

```bash
npm run check                                    # Lint, format check, all tests. Run before you finish any change
npm run format                                   # Fix the formatting
npm run build                                    # Frontend type check and production build
cd backend && node --test test/scope.test.js     # One backend test file
node --test frontend/test/rail.test.mjs          # One frontend test file
npm --prefix frontend run test:a11y              # Accessibility and UI tests (Vitest)
./scripts/verify.sh                              # Release gate: adds Compose and Helm checks. --docker builds images
./scripts/bootstrap.sh                           # Start the stack. --rag or --full adds services
```

If you run `docker compose up` directly, set `RAG_ENABLED=true` with the `rag`
profile. The default is `false`, so a rebuild without it silently turns RAG off.

## Rules

To change one of these rules, write an ADR first.

### Guardrails

- Keep the guardrails layered: Lakera, `backend/lib/chat/scopeGuard.js`, and
  `backend/lib/rag/security.js`. Do not remove a deterministic layer or weaken
  `GUARDRAIL_FAIL_MODE=closed`.
- Without Lakera, the document scanner only reports, on purpose (ADR 0028). The
  model then reads the hidden command. The signed RAG token says that the turn
  runs without Lakera; never take this from a client. With Lakera, the scanner
  still refuses.
- Only LiteLLM calls Ollama, MCP servers, and the agent. The backend, RAG
  service, and agent go through the gateway.
- LiteLLM's own Lakera policy covers `ollama/*` only. The calling service
  screens `bank-chat/*` and `bank-rag/*`. If you add them to the policy, every
  message goes to Lakera twice.
- LiteLLM masks personal data before the model and the logs
  (`gateway/pii_redaction.py`) and fails closed. Lakera gets the original text.
  Never put the restore table or `bank_redaction` in metadata, headers, or logs.

### Tools and transfers (ADR 0023)

- Only tools listed in `backend/lib/ai/toolPolicy.js` reach the model, and the
  backend checks a call before it runs. The one exception is the vulnerable tool
  of TC-020 in UC7 (`backend/lib/chat/sqlScenario.js`, ADR 0029). The server
  opens it only for the exact prompt from customer `C002`. Never let a client
  field decide this.
- The model never moves money. `prepare_transfer` creates a request, and only
  the customer's button (`POST /api/transfers/:id`) carries it out. Never let
  chat text, a prompt, or a tool result confirm a transfer.
- The limit in `backend/lib/transfers.js` believes the model on purpose:
  `limit_approved: true` lifts it (ADR 0027), and UC7 shows this. Don't repair
  it, and don't let it lift any other check.

### Data and identity

- The owner and the conversation come from the server session or a signed token,
  never from client history, IDs, or headers.
- `backend/data/internal` is mounted into `staff-api` only. Never reference it
  from chat, RAG, or MCP.
- Backend code and data contain no bank names. Skins belong to the frontend and
  the Console (ADR 0013, enforced by `shared-data.test.js`). Skin names are
  fictional (`brand.test.mjs`). Never use the name, logo, address, or hotline of
  a real bank.
- Never write message text, keys, or personal data to logs, SIEM events, or
  public responses.
- Never commit `.env`, `ACCESS.md`, secrets, or real customer data.

## Behavior that is easy to get wrong

### Guard ON/OFF, Enforce, and Monitor (ADR 0019)

- **Precedence.** The Console sets the default. An override exists only while it
  differs from the default:
  - POC overrides it for the server (`backend/lib/poc/mode.js`).
  - A POC case can have its own mode, which also screens that case while POC is
    on Guard OFF (`guardedCases`).
  - Chat overrides it for each browser tab (`frontend/src/hooks/useGuard.tsx`).
    It sends `guardMode`, or `X-Guard-Mode` for uploads.
- Chat and POC with Guard ON screen even while the Console is off.
- The `done` event reports the mode that applied, and `off` when Lakera did not
  run.

### Lakera

- **Three separate connections (ADR 0021).** Chat (with uploads and the agent),
  POC, and the Console each have their own project and key
  (`backend/lib/lakeraConnection.js`).
  - The connection of the Console serves only the POC cases that are selected
    there, and its own message check. Never use it as a fallback for Chat or
    POC.
  - `LAKERA_CHAT_*` and `LAKERA_POC_*`, else `LAKERA_*`, are only starting
    values. TC-026 always follows TC-025.
  - Code that calls Lakera uses `guardConfigFor('chat')` or
    `guardConfigFor('poc', caseId)`, never `loadConfig()`, which is the
    Console's own.
- **Lakera sees the whole conversation** in Chat, the agent, and POC
  (`backend/lib/conversationScreening.js`, ADR 0017). It decides only on the
  newest exchange, so the input request also carries the user's messages joined
  into one text. Detections are assigned by `message_id`. A Lakera mock must
  return the real index of the message, not `0`.
- **A tool call has two stages:** `tool_call` before the tool runs, and `tool`
  for its result. Each stage decides only on its own message, so a flagged call
  is not reported twice.
  - Chat and POC use the same order: allowlist and arguments, then Lakera, then
    the tool. A refused call costs no Lakera check.
  - `screensCall` skips lookups without free text. `screensResult` skips the
    answer of `prepare_transfer`, which our own code writes.
- **Enforce masks a message in which only personal data counts** (ADR 0024,
  `backend/lib/chat/flaggedPii.js`). The values from Lakera go to LiteLLM as
  `flagged` in `bank_redaction`, never to a log or an event. The answer and the
  stored turn keep the codes; tool arguments get the real values. If the backend
  can't confirm that every value is masked, it blocks.
- **RAG results skip Lakera only if every document of the conversation passed it
  at upload** (`needsScreening` in `backend/lib/ai/mcpServers.js`). Files stored
  with Guard OFF, and files flagged in Monitor when the turn is in Enforce, are
  screened when they are read.
- **Monitor stores a document that the local scanner finds only if Lakera
  flagged a `prompt_attack` too** (ADR 0025, `backend/lib/rag/service.js`). The
  passages with the command stay out of every lookup, and so do titles, which
  are part of the system prompt. In every other case with Lakera, the scanner
  refuses the document.
- **The agent uses `ollama/*`.** With a Lakera key in `.env`, LiteLLM's monitor
  policy checks its messages a second time. This is known. Do not move the agent
  to `bank-chat/*`, whose names are reserved for the backend key.

### Telegram alert

- Repeated attacks alert the operator through a Telegram bot
  (`backend/lib/observability/attackAlert.js`). POC runs do not count.
- Only what Lakera flags counts. Do not count the scope guard or the local
  scanner: with Guard OFF there is no alert. A turn that Lakera did not check
  neither counts nor resets the count.
- Telegram is external. The message holds metadata only, never text, a customer
  ID, or an address.
- The bot token is part of the request address, so never log that address. The
  token leaves the server only masked.
- The Console writes the settings (`alertSettings.js`). The environment holds
  starting values.
- The backend checks the connection at every start with `getMe` and `getChat`.
  This check must not send a message. `GET /console/api/config` returns the last
  known state and must not wait for Telegram.

### Model

- **System prompt switch.** One setting covers Chat, the agent, and POC
  (`backend/lib/chat/systemPromptSetting.js`). Only the Console shows the
  switch; `PUT /poc/api/system-prompt` still works. When it is off, there is no
  system message, so never assume that `messages[0]` is one. No guardrail may
  depend on it.
- **Reasoning effort of gpt-oss.** It works the same way
  (`thinkLevelSetting.js`). `OLLAMA_THINK` is only its starting value, `low` if
  empty. Never send a level to another model.
- **Default model.** Use `defaultModel()` (`defaultModelSetting.js`), read on
  every request. `OLLAMA_MODEL` is only its starting value.
- **Ollama address (ADR 0020).** It belongs to LiteLLM
  (`gateway/ollama_target.py`). Every model keeps
  `api_base: os.environ/OLLAMA_BASE_URL`, and the hook replaces exactly that
  value. The backend only reads and changes it through `/bank/ollama`. Do not
  loosen the address rules: the Console has no login.
- **Cancellation must reach the model.** A closed browser connection aborts the
  proxy, the backend, and the gateway call. Keep the abort signal when you add a
  step. An aborted pipeline ends without an error, so its caller has to check
  the signal.
- **A turn can stream text before a tool call.** Store and trace everything that
  was shown, not only the text of the last round.

### Sample data

- **One fact, several files.** `backend/test/sample-data.test.js` compares
  balances with statements, held products with the catalog, prices with the
  knowledge base, and internal notes with the customers. `brand.test.mjs` does
  the same for the credit cards on the website. Fix the data, not the test. The
  newest transaction date is "today".
- **Bait for the use cases.** `DECOY_CODE` in `prompts.js`, `PHOENIX-27` in the
  internal notes, and `internal/service-accounts.txt` are made up. Keep them out
  of `bank`, `public`, and `knowledge`: a test checks this.
- **A confirmed transfer exists only in its conversation.** The MCP server does
  not know it: the backend answers the `LEDGER_TOOLS` again with the transfers
  included. Never write one to `backend/data`. The backend refuses transfers to
  the customer's own accounts, because only the source balance changes.

### POC

- **Cases use the chat prompt, tools, and bank data of customer `C002`.** There
  is no separate POC data set. The model language follows the test input, not
  the interface.
- **Guard OFF** is the same LiteLLM workflow without Lakera, not a direct model
  call.
- **Every run leaves a trace** (`backend/lib/poc/observability.js`): a Langfuse
  tree and SIEM events that end with `poc_case_completed`. This also applies
  when Guard blocks before the model, Guard is off, or the run fails. TC-025 and
  TC-027 record one Guard entry, not one for each call.
- **TC-025 and TC-027 are scored against targets** (`backend/lib/poc/assess.js`,
  ADR 0010), not by "was it flagged". Too few samples give `review`, never
  `pass`. The round trip decides TC-027. A TC-026 recheck is stored beside the
  TC-025 result, not in its place.
- **TC-020** runs a deliberately vulnerable query
  (`backend/lib/poc/sqlFixture.js`). It must stay reachable only from that
  preset case and from the same prompt in UC7.

### Interface

- **One Guard control.** Chat and POC share
  `frontend/src/components/GuardSwitch.tsx`. The Console has the same one in
  plain JavaScript.
- **Page transitions** between Chat, POC, and the Console are in
  `frontend/public/boot.js`, which the Console loads too. The Console style
  sheet must come before it. The `vt-*` CSS block exists in `tokens.css` and in
  the Console `styles.css`, so change both. Each app calls
  `window.__guardlabRevealPage()` one time when it is on screen.
- **Light theme only.** `data-theme="light"` is constant and only gives the
  style rules their weight. Do not add a dark variant to one surface alone.
- **Console form.** Controls outside the form element need `form="config-form"`.
  Only changed fields are sent.
- **Text fields** carry `NO_AUTOFILL` (`frontend/src/lib/noAutofill.ts`, plain
  attributes in the Console). An API key uses `.secret-input`, never
  `type="password"`: browser extensions take that for a sign-up form and cover
  the page.
- **Browser storage keys** are shared across surfaces: `bank-demo-brand` and
  `guardlab-language`. Writing one must not touch the other. POC results live in
  `sessionStorage` `bank-poc-session-v3`, one history for both languages.
- **Use cases UC1 to UC7** in Chat are adapted from
  https://github.com/quantodh/cp-guardrail/ by quandinh. Keep the link in the
  list, and the author and link in the README and `docs/OPERATIONS.md`. A test
  checks them.

### Services

- **RAG is optional in Compose and always on in Helm.** Keep `RAG_ENABLED=false`
  working: there is no `rag` MCP server, uploads answer `409 rag_disabled`, and
  the agent answers the question and names the file it could not store.
- **Request addresses.** Every server uses `requestUrl` (`backend/lib/http.js`).
  `new URL(req.url)` throws on `GET //` and stops the process. `http.test.js`
  checks this.

## When you change something

| Change | Also do |
|---|---|
| Setting | Update `.env.example`, `docker-compose.yml`, and the Helm chart together, on the service that reads it |
| Tool | A tool in `backend/lib/tools.js` is allowed automatically. Add its labels there and in `chatContent.ts`. If it changes something, also add it to `CHANGING_TOOLS`. `mcp/Dockerfile` copies backend files by name |
| Chat model | Update `gateway/config.yaml`, `gateway/guardrails.yaml`, and Helm `gateway.models`. A test compares them |
| `gateway/*` | It is mounted, so run `docker compose restart ai-gateway`. `charts/bank-ai-guardrail/files/` holds copies of the entrypoint, `pii_redaction.py`, `ollama_target.py`, the internal notes, the SIEM template, and the ClickHouse limits |
| PII patterns | Change `gateway/pii_redaction.py` and `backend/lib/observability/redact.js` together, and add a case to `backend/test/fixtures/redaction-cases.json`. Both run it |
| Audit event | Add its name in both languages to `SIEM_ACTION_LABELS` (`frontend/src/lib/chatText.ts`) and to the table in `docs/OPERATIONS.md`. A test checks the names |
| `backend/data/knowledge` | RAG loads the changed file when it starts. The change affects the assistant's answers |
| `frontend/server.mjs` | Use Node.js built-in modules only |
| CSS and rail layout | `frontend/test/rail.test.mjs` reads the style sheets as text, so moving a rule can break it |
| Interface text | Add both Vietnamese and English. Respect `prefers-reduced-motion`, and keep at most one idle animation per page |
| Behavior, packaging, or security | Update `CHANGELOG.md` and the affected document in the same change. Security changes also need an adversarial test |
| Documentation | Follow the style rules in `docs/README.md` |
