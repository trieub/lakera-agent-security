# Coding standards

These rules apply to the whole repository. ESLint and Prettier decide on style; do not work around them.

## 1. Code

- The backend and MCP server are ES modules without a build step. The frontend is React 18 with strict TypeScript and Vite.
- Write small modules with early returns. Export only what another module uses. Delete dead code.
- Comment on the reason: a security boundary, a trade-off, a vendor quirk. The code already says what it does.
- Give every external call a timeout and an abort signal. Put a limit on bodies, streams, queues and caches.
- Never report success for something that failed. Collect partial failures and name them.
- Validate identifiers, types and ownership at the boundary. Parse request addresses with `requestUrl` from `backend/lib/http.js`; `new URL(req.url)` throws on input such as `//`.

## 2. Interface

- Use design tokens, not fixed colours. The font is Inter (`--font-sans`), self-hosted in `frontend/public/fonts/inter`. Load no external fonts or scripts; the Content Security Policy blocks them.
- Keep POC styles in the `poc*.css` files, which load only on `/poc`.
- Write every text in Vietnamese and English. Use stable keys in translated lists so that switching language does not remount content.
- Keep the shared preferences (`bank-demo-brand`, `guardlab-language`) independent. Writing one must not overwrite another.
- Motion answers an action or shows work in progress. Allow at most one idle animation per page, and respect `prefers-reduced-motion`.
- Animate `transform`, `opacity` or `clip-path`, never layout. Use `--ease-spring` for things that arrive and `--ease-out-quart` for the rest. `frontend/test/motion.test.mjs` checks this.

## 3. Security rules

Changing one of these needs an [ADR](adr/README.md).

1. Guardrails stay layered: Lakera, `chat/scopeGuard.js` and `rag/security.js`. Do not remove the deterministic parts or weaken the production fail-closed path.
2. Only LiteLLM calls models, tools and agents.
3. Keys, tokens, guest IDs and message text never go into logs, SIEM events or API responses. Customer endpoints answer through `publicErrors.js`.
4. Uploaded documents and tool results are untrusted input.
5. Client history, identifiers and headers never decide who owns something.
6. Internal notes (`backend/data/internal`) are mounted into the staff API only.
7. Backend and data are brand-neutral. Skins exist only in the interface, and their bank names, addresses and hotlines are fictional.
8. Treat the system prompt as disclosable: no credentials and no addresses of running services.

## 4. Tests

- **Backend:** `node:test` against mock Lakera, LiteLLM, Langfuse and Elasticsearch servers. Integration tests start the real processes.
- **Gateway:** `backend/test/gateway/pii_redaction_test.py` runs with the backend tests and needs Python 3. `litellm_check.py` runs in the LiteLLM image through `./scripts/verify.sh --docker`.
- **Frontend:** logic and interface contracts with `node:test`; accessibility with Vitest and axe-core.
- A fix comes with a test that fails without it. A security change comes with an adversarial test.
- **Sample data:** `backend/test/sample-data.test.js` and `frontend/test/brand.test.mjs` check that the same fact is the same in every file. When one fails, correct the data.
- Tests run offline, give the same result every time and finish quickly.

## 5. Configuration and packaging

- Add a new setting to `.env.example`, Compose and Helm together, or document it as an [advanced limit](DEPLOYMENT.md#advanced-limits).
- A new chat model needs its gateway entries, its Lakera policy entry and its Helm value. A test compares them.
- Write state files atomically with mode `0600`.

## 6. Before you ask for a review

- [ ] `npm run check` and `npm run build` pass, and `./scripts/verify.sh` if packaging changed
- [ ] A test covers the change, including its limits and error paths
- [ ] Nothing exposes a secret, personal data or an internal address
- [ ] The documentation and changelog match the code
