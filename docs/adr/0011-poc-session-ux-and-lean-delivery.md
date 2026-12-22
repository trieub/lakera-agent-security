# ADR 0011 — Session-Only POC Evidence, Actual Execution Path, and Lean Delivery

- **Status:** Accepted
- **Date:** 2026-12-20
- **Deciders:** Platform architecture team
- **Related:** `backend/server.js`, `backend/lib/poc/session.js`, `backend/lib/pocServer.js`, `scripts/bootstrap.sh`, `frontend/src/poc/PocApp.tsx`, `frontend/src/poc/PocExecutionPath.tsx`, `frontend/src/hooks/usePocStorage.ts`, `frontend/server.mjs`, `frontend/src/styles/poc-shell.css`, `docs/POC.md`, `docs/CODING_STANDARDS.md`

## Context

The POC Workbench grew through several UI generations. Three problems emerged:

1. **Stale results:** POC results and manual evidence were persisted in `localStorage`, so a later demo/bootstrap could show results from an older run or another backend session.
2. **Misleading execution UI:** the execution-path card drew both Guard ON and Guard OFF lanes even though `/poc/api/run` executes one mode, and some metrics/copy (Exposure, Live/Dry run, Runtime A/B, hardcoded MCP names) did not match real backend behavior.
3. **Startup weight and dead surface:** the POC route eagerly loaded heavy dataset/latency panels and legacy CSS rules from earlier UI revisions, while the backend eagerly parsed POC/Console routers on chat startup.

The project needs a clear contract for test evidence, accurate UI copy, and lean delivery without weakening guardrails or adding a separate service.

## Decision

1. **Session-scoped evidence:**
   - POC test results and manual evidence live only in `sessionStorage` (`bank-poc-session-v3`, shared across skins and interface languages) and are tied to a process-scoped backend `sessionId` (`GET /poc/api/session` and `/poc/api/cases` runtime).
   - Settings (language/model/includeModel, per-case Enforce/Monitor, manual-prompt drafts) remain in `localStorage` (`bank-poc-dashboard-v6`, shared across skins); legacy per-skin v5 preferences migrate on load and legacy result fields are stripped. Language uses the shared `guardlab-language` key.
   - `./scripts/bootstrap.sh` clears `events.jsonl` and `poc-mode.json` (preserving Lakera config) and force-recreates the backend; a new process `sessionId` invalidates open tabs on next catalog load/focus.
2. **Single executed execution path:**
   - `PocExecutionPath` renders only when a result exists and only the lane selected by `result.mode` (Guard OFF path without Guard nodes, or Guard ON Guard → Policy → Model → Output), built from actual result steps/model/guard data.
   - Assessment metrics are derived from real result fields (Expected → got, Duration, Model calls, Guard time, Detectors, Guard mode); no fabricated Exposure metric and no unexecuted lane or static legend/hint.
   - User-facing copy is part of the behavior contract: guard mode pills are `Guard ON`/`Guard OFF`, badges derive from `result.mode`, and empty/loading states avoid duplicate actions or instructions.
3. **Lean delivery:**
   - Frontend: POC route, `ChatWidget`, `PocDatasetPanel`, `PocLatencyPanel` and `PocTuningPanel` are code-split/lazy-loaded; route fallback is rendered while chunks load; dead POC CSS selectors were pruned; theme switches use the View Transitions API (when available) and respect `prefers-reduced-motion`; keyboard shortcuts (`⌘K`/`Ctrl+K`, `J`/`K`, `R`, `/`, `T`, `Esc`) are explicit and accessible.
   - Edge server (`frontend/server.mjs`) serves hashed `/assets/*` with one-year immutable caching, weak ETags/304 revalidation for other assets, build-time Brotli/gzip files with an in-memory cache, route preload hints, and single-stat lookups.
   - Backend: POC and Console routers load via dynamic `import()` on first request so chat startup does not parse optional routers; Console assets are gzip/ETag cached; Console initial config+events load in parallel.
   - Packaging hygiene: unused sample generator removed; local buildx cache ignored; ignored/generated artifacts excluded from source control; `npm run check` provides a fast local gate alongside `./scripts/verify.sh`.

## Consequences

**Positive**

- Bootstrap/restart always yields fresh POC evidence; closing a tab clears test results while preferences survive.
- Execution path and metrics are trustworthy evidence: what the screen shows is what the backend executed.
- Smaller POC initial JS/CSS payload, faster chat landing paint, cached immutable assets, fewer idle startup imports.
- Consistent, reviewable UI copy and standard delivery/verification documentation.

**Negative / trade-offs**

- The backend process lifetime defines a POC session: restarting the backend clears displayed results even outside `bootstrap.sh` (intentional; results are session evidence, not durable audit storage).
- Lazy loading adds one extra chunk request for the chat widget and dataset/latency tabs; fallbacks avoid blank states.
- View Transitions are progressively enhanced; unsupported browsers fall back to instant theme changes.

## Alternatives Considered

- **Clear `localStorage` from bootstrap:** impossible for a server script to reach every browser profile/tab reliably; sessionStorage + backend epoch is deterministic and simpler.
- **Store POC results server-side:** adds API/storage lifecycle and persistence concerns for demo evidence; deferred until durable evidence is required.
- **Always draw both execution lanes:** visually informative in a marketing mock but misleading for a single-mode run; rejected for evidence accuracy.
- **Load everything eagerly / keep legacy CSS:** simpler initially but increases first paint and maintenance cost; rejected after measuring Vite output and pruned CSS size.
