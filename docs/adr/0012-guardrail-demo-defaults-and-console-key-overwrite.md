# ADR 0012: Demo defaults and the Chat mode switch

- **Status:** Accepted. Amended by
  [ADR 0019](0019-console-sets-the-system-default.md); extended by
  [ADR 0021](0021-lakera-project-per-surface.md)
- **Date:** 2026-12-20
- **Code:** `backend/lib/guardrailStore.js`, `backend/console-ui/app.js`,
  `frontend/src/components/ChatWidget.tsx`

## Context

The usual demo needed extra steps: enable output screening separately and choose
to continue when Lakera is down. Separate checkboxes for clearing saved keys
made it unclear how to replace a key.

The project prefers fail-closed defaults. This record documents a deliberate
exception for demos.

## Decision

1. **Defaults until the Console saves its own settings:** Enforce mode (Monitor
   since 2026-12-23, see the last addendum), input screening on, output
   screening off, and continue when Lakera does not answer (`failMode: open`).
   The scope guard and document scanner are always active.
2. **Keys:** entering a new key replaces the old one, and an empty field keeps
   it. The checkboxes are gone; the API keeps `clearApiKey` and
   `clearPlatformApiKey` for scripts.
3. **Production** sets `GUARDRAIL_MODE=enforce`, `GUARDRAIL_FAIL_MODE=closed`
   and `GUARDRAIL_REQUIRE_ACTIVE=true`, and enables output screening.

## Consequences

- A demo needs only the key, the project ID and a save.
- When Lakera is down, content passes without its check. The user sees a warning
  and the deterministic layers still run.
- Answers are not screened until an operator enables it.
- Settings saved before this change keep their values.

## Alternatives

- **Keep fail-closed defaults:** safer, but against the requested demo flow.
- **Hard-code fail-open:** would remove the path to production.

## Addendum: Chat has its own mode (2026-12-21)

Chat used to follow or override the Console mode, which made the applied policy
unclear. Now the chat settings offer only Enforce and Monitor. The choice is
saved per tab (`bank-demo-guard-mode`, default Enforce) and sent with every
message. The Console still controls the connection, what is screened and the
fail mode, and its mode applies to API clients that send none.

A user can therefore choose Monitor. [Security](../SECURITY.md) lists this as a
demo opening to close before production.

## Addendum: uploads follow the Chat mode (2026-12-22)

An upload sends the same choice as `X-Guard-Mode`. In Monitor, a document
flagged by Lakera is stored and the chat shows a warning with a link to Lakera.
In Enforce, it is blocked. The local document scanner blocks in both modes.
Without the header, the Console mode applies.

## Addendum: Monitor is the default Console mode (2026-12-23)

Until the Console saves its own settings, the mode is now Monitor instead of
Enforce: Lakera's detections are recorded and shown, and the content goes on. It
applies to POC, the A2A agent and API clients that send no mode. Chat keeps its
own default, Enforce. The scope guard and document scanner still block in both
modes, except where Lakera already flagged the input.

An installation that never saved its settings changes from blocking to recording
with this release. Production sets `GUARDRAIL_MODE=enforce` or saves Enforce in
the Console.
