# Coding standards

Applies to `backend/`, `frontend/`, `mcp/`, `gateway/`, `charts/` and `scripts/`.

## 1. Toolchain

Node.js 22.18 or later, ES modules, no build step for backend code. React 18, Vite and strict TypeScript in the frontend. ESLint and Prettier decide on style; do not work around them.

## 2. Code

- Write small modules with early returns. Export only what is used elsewhere. Delete dead code.
- Comment the *why*: security boundaries, trade-offs, vendor quirks. The code already says what it does.
- Give every external call a timeout and an abort signal. Cap bodies, streams, queues and caches.
- Never report success for something that failed. Collect partial failures and name them.
- Validate IDs, types and ownership at the boundary. Never trust client state.
- Use design tokens instead of fixed colours, keep POC styles on `/poc`, load no external fonts or scripts, and respect `prefers-reduced-motion`.
- Use stable keys for translated lists so that switching language does not remount content. Keep the shared preferences (`bank-demo-brand`, `guardlab-language`, POC/Console `guardlab-theme`) independent; writing one preference must not overwrite another.
- Chat's Enforce/Monitor choice is local to Chat (`bank-demo-guard-mode` in `sessionStorage`) and is sent as `guardMode` on every chat request. Do not silently sync it from the Guardrail Console mode; keep the Console policy default for API clients that omit `guardMode`.

## 3. Security rules

These need an ADR to change:

1. Guardrails stay layered: Lakera, `chat/scopeGuard.js` and `rag/security.js`. Do not remove the deterministic parts or weaken the production fail-closed path.
2. Only LiteLLM calls models, tools and agents.
3. Keys, tokens, guest capabilities and message text never go into logs, SIEM events or API responses. Customer endpoints answer through `publicErrors.js`.
4. Uploaded documents and tool results are untrusted input.
5. Internal notes (`backend/data/internal`) are mounted only into the staff API.
6. Backend and data are brand-neutral. Bank skins (`blue`, `red`, `green`) exist only in the interface.

Treat everything in the system prompt as disclosable: no credentials, no addresses of running services.

## 4. Tests

- Backend: `node:test` against mock Lakera, LiteLLM, Langfuse and Elasticsearch servers; integration tests start the real processes.
- Frontend: logic and interface contracts with `node:test`, accessibility with Vitest and axe-core.
- A fix comes with a test that fails without it. Tests are offline, deterministic and fast.
- CI (`.github/workflows/ci.yml`) runs a production dependency audit, CycloneDX SBOM generation, secret scan, lint/format, `./scripts/verify.sh` and a release image build smoke on pull requests and pushes to `main`/`master`.

## 5. Configuration and packaging

- A new setting goes into `.env.example`, Compose and Helm together, or is documented as an advanced limit in [`DEPLOYMENT.md`](DEPLOYMENT.md) §2.
- A new chat model needs its gateway entries, its Lakera policy entry and its Helm value. Tests compare the three.
- State files are written atomically with mode `0600`.

## 6. Review checklist

- [ ] `npm run check` and `npm run build` pass; `./scripts/verify.sh` if packaging changed
- [ ] The change has a regression test
- [ ] Ownership, limits and error paths are covered
- [ ] No secret, personal data or internal address is exposed
- [ ] Documentation, chart README and changelog match the code
