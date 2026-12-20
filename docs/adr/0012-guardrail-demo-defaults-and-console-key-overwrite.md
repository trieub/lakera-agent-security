# ADR 0012 — Demo guardrail bootstrap defaults and Console key overwrite

- **Status:** Accepted
- **Date:** 2026-12-20
- **Deciders:** Demo product owner, engineering
- **Related:** `backend/lib/guardrailStore.js`, `backend/console-ui/app.js`, `backend/console-ui/index.html`, `docker-compose.yml`, `charts/bank-ai-guardrail/values.yaml`, `docs/SECURITY.md`

## Context

The demo Guardrail Console required two extra steps for the common demo flow: enabling output screening separately and selecting "let chat continue" when Lakera is unavailable. The Console also exposed "Clear saved API key" checkboxes alongside the key inputs, which made key rotation unclear: entering a new key could look like it needed a separate clear step.

The workspace guidance prefers fail-closed defaults and explicit approval for weakening them. This ADR records an explicit demo-product decision: the bootstrap defaults are tuned for uninterrupted demos, while the security controls and production hardening path remain available.

## Decision

1. **Bootstrap defaults** (`guardrailStore.envDefaults`, used until `/console` saves its own config):
   - `screenInput: true`
   - `screenOutput: false` (output screening must be enabled explicitly in `/console`)
   - `failMode: 'open'` when Lakera does not respond (network error, timeout, exhausted quota); `GUARDRAIL_FAIL_MODE=closed` still overrides this for production.
   - `mode: 'enforce'` and the deterministic scope guard + local RAG scanner remain unchanged and always active.
2. **Console key handling:**
   - Remove the "Clear saved API key" and "Clear saved Platform API key" checkboxes from `/console`.
   - Entering a non-empty new key and saving overwrites the stored key directly; leaving the field blank keeps the existing key.
   - The backend API retains explicit `clearApiKey` / `clearPlatformApiKey` flags for scripted rotation/removal without the Console UI.
3. **Production guidance:** set `GUARDRAIL_FAIL_MODE=closed`, `GUARDRAIL_REQUIRE_ACTIVE=true`, and enable output screening in `/console`; Compose/Helm/env values remain configurable.

## Consequences

**Positive**

- Demo setup needs only API key + Project ID + save; new keys overwrite in one step.
- Input screening remains on by default and deterministic safety layers still protect chat/RAG.
- Production can restore fail-closed and output screening without code changes.

**Negative / trade-offs**

- When Lakera is down, flagged content can pass the external Guard layer in the default demo configuration; users still see a degraded warning and deterministic scope/RAG checks still run.
- Output content is not screened by Lakera until an operator enables output screening.
- Saved configs created before this change keep their stored `screenOutput`/`failMode` values; only new/default configs use the new bootstrap values.

## Alternatives Considered

- **Keep fail-closed/output-on defaults and only hide the checkboxes:** safe by default but conflicts with the requested demo workflow.
- **Remove the backend clear flags entirely:** reduces rotation flexibility for scripts/operations; keeping them behind the API avoids a UI footgun.
- **Hard-code fail-open without env override:** removes production hardening path; rejected in favour of `GUARDRAIL_FAIL_MODE=closed`.
