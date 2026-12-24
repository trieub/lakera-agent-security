# Coding standards

This document lists the rules that every change in this repository must meet.
ESLint and Prettier decide on code style. Don't work around them.

## Code

- Write the backend and the MCP server as ES modules without a build step. Write
  the frontend in React 18 with strict TypeScript.
- Keep modules small, and return early. Export only what another module uses.
  Delete dead code.
- In a comment, explain the reason: a security boundary, a trade-off, or a
  vendor quirk. Don't repeat what the code says.
- Give every external call a timeout and an abort signal. Limit the size of
  bodies, streams, queues, and caches.
- Never report success for something that failed. Collect partial failures and
  name them.
- Validate identifiers, types, and ownership at the boundary.
- To parse a request address, use `requestUrl` from `backend/lib/http.js`. The
  expression `new URL(req.url)` throws an error on input such as `//`.

## Interface

- **Design tokens:** use tokens instead of fixed colors.
- **Fonts and scripts:** use the self-hosted Inter font (`--font-sans`) in
  `frontend/public/fonts/inter`. The Content Security Policy blocks external
  fonts and scripts.
- **POC styles:** keep them in the `poc*.css` files, which load only on `/poc`.
- **Languages:** write every text in Vietnamese and English. In translated
  lists, use stable keys so that a language switch doesn't remount the content.
- **Shared preferences:** keep `bank-demo-brand` and `guardlab-language`
  independent. Writing one must not overwrite the other.

### Motion

`frontend/test/motion.test.mjs` checks these rules:

- Use motion to respond to an action or to show work in progress. Allow at most
  one idle animation per page.
- Respect `prefers-reduced-motion`.
- Animate `transform`, `opacity`, or `clip-path`, never layout.
- Use `--ease-spring` for elements that arrive and `--ease-out-quart` for
  everything else.

## Security

To change one of these rules, write an
[architecture decision record (ADR)](adr/README.md) first.

- Keep the guardrails layered: Lakera, `chat/scopeGuard.js`, and
  `rag/security.js`. Don't remove a deterministic layer or weaken the
  fail-closed path for production.
- Let only LiteLLM call models, tools, and agents.
- Never write keys, tokens, guest IDs, or message text to logs, audit events, or
  API responses. Customer endpoints answer through `publicErrors.js`.
- Treat uploaded documents and tool results as untrusted input.
- Never use client history, client identifiers, or headers to decide who owns
  something.
- Mount the internal notes (`backend/data/internal`) into the staff API only.
- Keep the backend and the data free of bank names. Skins exist only in the
  interface, and their names, addresses, and hotlines are fictional.
- Assume that users can read the system prompt. Don't put credentials or
  addresses of running services in it.

## Tests

- A fix includes a test that fails without it. A security change includes an
  adversarial test.
- Tests run offline, finish quickly, and give the same result every time.

The following suites exist:

| Suite | Tools | Notes |
|---|---|---|
| Backend | `node:test` with mock Lakera, LiteLLM, Langfuse, and Elasticsearch servers | Integration tests start the real processes |
| Gateway | `backend/test/gateway/pii_redaction_test.py` | Runs with the backend tests and needs Python 3 |
| Gateway in the real image | `litellm_check.py` | Runs with `./scripts/verify.sh --docker` |
| Frontend logic | `node:test` | |
| Accessibility | Vitest and axe-core | |
| Sample data | `backend/test/sample-data.test.js` and `frontend/test/brand.test.mjs` | Checks that the same fact has the same value in every file. If a test fails, correct the data |

## Configuration and packaging

- Add a new setting to `.env.example`, Compose, and Helm together, or document
  it as an [advanced limit](DEPLOYMENT.md#advanced-limits).
- Add a new chat model to the gateway configuration, the Lakera policy, and the
  Helm values. A test compares them.
- Write state files atomically with mode `0600`.

## Before you request a review

- [ ] `npm run check` and `npm run build` pass.
- [ ] If packaging changed, `./scripts/verify.sh` passes.
- [ ] Tests cover the change, including its limits and error paths.
- [ ] The change exposes no secret, personal data, or internal address.
- [ ] The documentation and the changelog match the code.
