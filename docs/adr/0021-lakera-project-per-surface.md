# ADR 0021: Chat and POC may each have their own Lakera project and key

- **Status:** Accepted
- **Date:** 2026-12-23
- **Extends:** [ADR 0012](0012-guardrail-demo-defaults-and-console-key-overwrite.md) and [ADR 0019](0019-console-sets-the-system-default.md)
- **Code:** `backend/lib/lakeraConnection.js`, `frontend/src/components/LakeraMenu.tsx`

## Context

One Lakera project served everything. POC changes the policy of that project in TC-026, which also changed the screening of Chat, and test attacks filled the same dashboard as the chat. Evaluators work with two projects and two API keys.

## Decision

1. The Console keeps the default connection. Chat and POC may each have a project ID, an API key, or both. What one leaves empty comes from the Console.
2. **Chat** covers everything that runs the chat pipeline: Chat, its uploads in the RAG service, and the A2A agent. **POC** covers its cases, datasets and latency runs, and the Platform API calls.
3. Both are set behind the key icon in the top bar of `/` and `/poc`, through the Console API. The value is server-wide, like the settings of the Console. The default connection is behind the same icon in the Console, with the region and the Platform API key; that panel names the surfaces with their own connection.
4. A connection, also the default one, is saved in the interface only after Lakera accepted it. Each save is one Guard call.
5. Only the project and the key can differ. Region, mode, fail mode, timeout and detectors stay in the Console, so a key is only sent to the address that is set there.
6. An own value stays until it is removed, also when it equals the Console's. This differs from the mode in ADR 0019: whoever enters a project for POC expects POC to keep it when the Console changes.
7. A key is stored in a file on the shared volume, readable by the service user only, and leaves the server only masked. The audit event `lakera_connection_updated` says which surface changed and whether it has its own project or key, never their values.
8. `LAKERA_CHAT_*` and `LAKERA_POC_*` in the environment are starting values, like `LAKERA_API_KEY` for the Console. They count until something is saved. **Use Console’s** is saved as a choice, so it also wins over them. Restore defaults deletes what was saved and returns to them.

## Consequences

- TC-026 can tune the POC project without touching Chat. With a shared project it still changes both.
- The project of POC wins over `LAKERA_PLATFORM_PROJECT_ID`. The Platform API key stays one for all, so it must have access to the project of POC.
- `/api/guardrail/status` reports the connection of Chat.
- LiteLLM's own monitor policy for `ollama/*` still uses the key and project from `.env`.
- A starting value is not checked with Lakera when the stack starts. **Check and save** behind the key icon checks it.
- The settings have no login of their own. `ADMIN_BASIC_AUTH` protects them, because they are part of the Console API; Chat visitors without the password can then not change them.

## Alternatives

- **Both connections in the Console form:** one place, but the person who runs POC would set it on another page.
- **Per browser, like the Guard choice of Chat:** the key would have to live in the browser.
- **Only variables in `.env`:** a change would need access to the server and a restart.
