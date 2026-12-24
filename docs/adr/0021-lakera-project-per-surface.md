# ADR 0021: Chat, POC and the Console each have their own Lakera project and key

- **Status:** Accepted
- **Date:** 2026-12-23
- **Extends:**
  [ADR 0012](0012-guardrail-demo-defaults-and-console-key-overwrite.md) and
  [ADR 0019](0019-console-sets-the-system-default.md)
- **Code:** `backend/lib/lakeraConnection.js`,
  `frontend/src/components/LakeraMenu.tsx`

## Context

One Lakera project served everything. POC changes the policy of that project in
TC-026, which also changed the screening of Chat, and test attacks filled the
same dashboard as the chat. Evaluators work with two projects and two API keys.

## Decision

1. There are three separate connections, each a project ID and an API key. None
   replaces another: a surface without its own is not screened, and says so.
2. **Chat** covers everything that runs the chat pipeline: Chat, its uploads in
   the RAG service, and the A2A agent. **POC** covers its cases, datasets and
   latency runs, and the Platform API calls. The **Console** connection serves
   only the POC cases that are chosen there, and the Console's own message
   check.
3. Each is set behind the key icon in the top bar of its page, through the
   Console API. The value is server-wide, like the settings of the Console.
4. A connection is saved in the interface only after Lakera accepted it. Each
   save is one Guard call. The backend also tests the Console connection each
   time it starts, up to three times while Lakera cannot be reached, and the
   Console shows the result.
5. Only the project and the key differ. Guard ON/OFF, region, mode, fail mode,
   timeout and detectors come from the Console settings, so a key is only sent
   to the address that is set there. Guard can be switched on without a
   connection of the Console.
6. The Console chooses the POC cases by number, for example to compare two
   projects. The choice needs a saved connection but no Guard call. TC-026 is
   not in the list: it tunes the policy that TC-025 is measured on, so it always
   follows TC-025.
7. A key is stored in a file on the shared volume, readable by the service user
   only, and leaves the server only masked. The audit event
   `lakera_connection_updated` says which surface or which cases changed, never
   the project or key.
8. `LAKERA_CHAT_*` and `LAKERA_POC_*` in the environment are starting values.
   Where one is empty, `LAKERA_API_KEY` or `LAKERA_PROJECT_ID` counts, so an
   installation with one key in `.env` screens everything. They apply until
   something is saved; Restore defaults returns to them and clears the chosen
   cases.
9. The Console panel does not show the region and the Platform API key. They are
   set once per installation, with `LAKERA_BASE_URL` and
   `LAKERA_PLATFORM_API_KEY`; `PUT /console/api/config` still accepts both.

## Consequences

- **A key that was only saved in the Console no longer screens Chat, uploads,
  the agent and POC.** Enter it on their pages or in `.env`. Until then the
  overview of the Console names them, Chat and POC show that Lakera screens
  nothing, and with `GUARDRAIL_REQUIRE_ACTIVE=true` Chat answers `503`. The
  deterministic layers do not depend on it.
- TC-026 can tune the POC project without touching Chat. If both use the same
  project it still changes both.
- The Platform API key stays one for all, so it must have access to the project
  of POC, and to the Console's if TC-025 uses that one.
- The first save in the Console stores the region with the other settings. A
  later change of `LAKERA_BASE_URL` then needs Restore defaults or
  `PUT /console/api/config`.
- With cases on two projects, the results of one POC run come from two policies.
  The key icon of POC lists the cases on the Console's connection.
- `/api/guardrail/status` and the status in the Console report the connection of
  Chat.
- LiteLLM's own monitor policy for `ollama/*` still uses the key and project
  from `.env`.
- A starting value is not checked with Lakera when the stack starts.
  **Check and save** behind the key icon checks it.
- The settings have no login of their own. `ADMIN_BASIC_AUTH` protects them,
  because they are part of the Console API; Chat visitors without the password
  can then not change them.

## Alternatives

- **Both connections in the Console form:** one place, but the person who runs
  POC would set it on another page.
- **Per browser, like the Guard choice of Chat:** the key would have to live in
  the browser.
- **Only variables in `.env`:** a change would need access to the server and a
  restart.
- **The Console connection as a default for Chat and POC:** one key would be
  enough at the start, but it was not clear which project a message or case was
  screened with. This was the first version of this decision.
