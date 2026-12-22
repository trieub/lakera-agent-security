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

### Addendum — Chat Enforce/Monitor switch is local to Chat (2026-12-21)

- **Context:** The Chat settings previously followed or overrode the Guardrail Console mode, which made the applied policy ambiguous. The product decision is that Chat offers its own two-option guardrail switch.
- **Decision:** Chat settings expose only Enforce and Monitor (no "Follow Guardrail Console" option). The choice is saved in `sessionStorage` `bank-demo-guard-mode` (default `enforce`), sent as `guardMode` on every `POST /api/chat`, and does not change when the Console mode changes. Console still owns `enabled`, credentials, `screenInput`, `screenOutput`, `failMode` and remains the default policy for API clients that omit `guardMode`.
- **Consequences:** The Chat footer and per-turn events show the Chat-selected mode; Monitor shows a hint that flagged content is still answered. Changing Console mode affects API/POC defaults but not the open Chat selection. Because a browser user can select Monitor (and API clients can send `guardMode`), this is documented in `docs/SECURITY.md` §1 and must be removed or constrained for production policy enforcement.

### Addendum — Chat uploads follow the Chat switch (2026-12-22)

- **Decision:** a chat upload sends the Chat Enforce/Monitor choice as `X-Guard-Mode` (backend → RAG service), like `guardMode` on chat turns. Monitor stores a document Lakera flags (`guardrail.decision: flagged`, Lakera request id kept) and the chat shows a warning with a Lakera dashboard link; Enforce blocks it. The deterministic document injection scan still blocks in both modes. Without the header (A2A agent, API clients) the Console mode applies.
- **Consequences:** in Monitor a flagged document reaches the model, which is the purpose of the demo mode; `docs/SECURITY.md` §1 lists it as a demo opening.

