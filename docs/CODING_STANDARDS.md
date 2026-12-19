# Coding Standards

| Field | Value |
|---|---|
| Version | 1.4.0 |
| Applies to | `backend/`, `frontend/`, `mcp/`, `gateway/`, `charts/`, `scripts/` |

## 1. Toolchain

- Node.js **>= 22.18** (`.nvmrc`, `engines`), ESM (`"type":"module"`), no build step for backend/MCP.
- Root: Prettier (check in CI), ESLint (flat config, React Hooks rules), TypeScript ESLint.
- Frontend: React 18 + Vite 5 + strict TypeScript (`npm run typecheck`), lazy route chunks, no CSS framework.
- Commands: `npm run lint`, `npm run format:check`, `npm run test:frontend`, `npm test`, `npm run build`, `./scripts/verify.sh`.

## 2. Code Rules

- **Simple and explicit:** small modules, early returns, named exports only where reused, no clever abstractions or dead code.
- **Comments explain why**, especially security boundaries, trade-offs and vendor quirks; avoid restating the code.
- **Errors:** attach HTTP `status` where relevant; never leak secrets/keys; log concise context, not raw prompts/PII.
- **Async:** bound external calls with timeouts/signals; never block the event loop with unbounded sync work on hot paths; close streams/readers; cap buffers/queues/body sizes.
- **State:** server owns conversation/session state; client results are untrusted; validate ids, types and ownership at boundaries.
- **Frontend:** route-level `lazy` + `Suspense` for heavy screens, `ErrorBoundary` for chunk/render failures, memoize expensive derivations, debounce persistence, respect `prefers-reduced-motion`.
- **Styling:** use design tokens (`tokens.css` for site, GuardLab variables for POC), avoid hardcoded colors that break light/dark; keep POC CSS scoped to `/poc`; no external font/CDN requests (self-hosted assets, CSP `'self'`).
- **Formatting:** Prettier defaults (single quotes, 120 cols); no manual formatting exceptions.

## 3. Security-Critical Rules

- Guardrails are layered: Lakera + deterministic `scopeGuard.js` + local RAG scanner. Never remove deterministic controls or weaken fail-closed defaults without an ADR.
- Only LiteLLM talks to model providers/tools/agents; backend/RAG/agent must not call Ollama or upstream MCP directly.
- Never log or return API keys, session tokens, guest capabilities, message content or document text; SIEM sanitizer key list must stay aligned with new fields.
- Ownership: conversations/documents scoped by `customerId` / `guest:<cap>` / `a2a` + conversationId + brand; check before read/write/delete.
- Untrusted content: uploaded documents and tool results are untrusted; screen, strip invisible controls, keep system instructions in `system` role.
- Admin surfaces (`/console`, `/poc`) are demo-open unless protected by ingress or `ADMIN_BASIC_AUTH`; production docs must state this.
- Internal notes (`backend/data/internal`) are mounted only to `staff-api`; never reference them from chat/RAG/MCP.

## 4. Testing

- Backend: `node:test` with mock HTTP servers for LiteLLM/Lakera/Langfuse/Elasticsearch; integration tests spawn real backend/RAG/agent processes. Add regression tests for guardrails, ownership, validation, limits, timeouts and deployment parity.
- Frontend: pure logic tests via Node type stripping (`frontend/test/*.test.mjs`); edge proxy tests spawn `frontend/server.mjs`; Vitest + jsdom + axe-core accessibility/focus-trap tests (`frontend/test-a11y/*.test.mjs`); add tests for NDJSON/SSE parsing, storage parsing, POC helpers and security headers/auth.
- Every behavior/security change needs a failing-then-passing regression test. Keep tests deterministic, offline and fast; no real network/LLM calls.

## 5. Infrastructure and Docs

- Keep `docker-compose.yml`, Helm values/templates, `.env.example`, chart README and docs in sync for any new env var or service.
- New env vars must be wired (or explicitly documented as internal) and listed in `.env.example`; secrets never in defaults for production.
- Use atomic file writes with 0600 permissions for state; volumes/PVCs documented in `DEPLOYMENT.md`.
- Pin image tags/digests for release artifacts; update `CHANGELOG.md` and versions consistently.
- Docs must be concise and code-accurate; remove stale claims instead of keeping duplicated prose.

## 6. Review Checklist

- [ ] `npm run lint && npm run format:check` pass
- [ ] Backend + frontend tests pass (new regression tests added)
- [ ] `npm run build` passes; POC route remains code-split
- [ ] `docker compose config -q` and `helm lint/template` pass when affected
- [ ] No secret/PII/guest-capability leakage; ownership/scope checks preserved
- [ ] Docs/CHANGELOG/compose/Helm/.env.example updated
- [ ] No dead code or stale test counts; comments explain non-obvious why
