# ADR 0011: POC results last for one session and show only what ran

- **Status:** Accepted
- **Date:** 2026-12-20
- **Code:** `backend/lib/poc/session.js`, `frontend/src/hooks/usePocStorage.ts`,
  `frontend/src/poc/`, `frontend/server.mjs`

## Context

The workbench had three problems:

1. Results were kept in `localStorage`, so a demo could show results from an
   older run or another backend.
2. The execution path showed both the Guard ON and OFF lanes although only one
   had run, and some figures did not come from real data.
3. The route loaded heavy panels and old styles at once, and the backend loaded
   the POC and Console code at start.

## Decision

1. **Results belong to a session.** They live in `sessionStorage`
   (`bank-poc-session-v3`) and are tied to an ID that changes when the backend
   restarts. There is one history for all skins and both languages. Settings
   stay in `localStorage` (`bank-poc-dashboard-v6`).
2. **Show only what ran.** The execution path draws the lane that was executed,
   from the recorded steps. Every figure comes from the result.
3. **Load only what is needed.** POC panels and the chat widget are loaded on
   demand. The backend imports the POC and Console code on the first request.
   Assets are compressed at build time and cached.

## Consequences

- A restart always starts with fresh evidence, while preferences survive.
- What the screen shows is what the backend did.
- The first page load and the backend start are lighter.
- Results are not a permanent record. Export what you need.
- The first use of a panel needs one more request.

## Alternatives

- **Clear `localStorage` from the bootstrap script:** a server script cannot
  reach browsers.
- **Store results on the server:** adds storage and an API for demo evidence.
  Possible later.
- **Always draw both lanes:** attractive, but misleading.
