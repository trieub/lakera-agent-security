# ADR 0026: A chat tab can switch off the scope guard

- **Status:** Accepted
- **Date:** 2026-12-25
- **Amends:** [ADR 0003](0003-layered-guardrails.md) and
  [ADR 0012](0012-guardrail-demo-defaults-and-console-key-overwrite.md)
- **Code:** `backend/lib/chat/pipeline.js`,
  `frontend/src/components/ChatWidget.tsx`

## Context

The scope guard is a deterministic layer that blocks known prompt injection and
restricted topics before the model call. It runs even with Guard OFF
([ADR 0012](0012-guardrail-demo-defaults-and-console-key-overwrite.md),
[ADR 0018](0018-scope-guard-blocks-known-patterns-only.md)). For the demo, the
Wood AI interface needs to show what the assistant does without this check, as
it already can with Guard OFF and the Demo setting.

Turning the scope guard off weakens one of the layered guardrails, so this ADR
records the limit of that control.

## Decision

1. The header of the assistant has a shield icon to the right of the Demo icon.
   It switches the scope guard on or off for that browser tab. The default is
   on, and the choice lives in `sessionStorage` under
   `bank-demo-scope-guard`. Restoring the defaults clears it. It applies to
   typed messages and to the Demo scenarios, whose expected results follow it.
2. `POST /api/chat` accepts an optional Boolean `scopeGuard` field. When it is
   omitted or `true`, the turn runs the scope guard. When it is `false`, the
   turn skips only `analyzeScope`. Any other value returns `400` before Lakera
   or the model runs.
3. The switch belongs to Chat. The A2A agent builds its own pipeline request and
   never sends this field, and the POC workbench, uploads, and the Console keep
   their current behavior.
4. No other layer changes. Lakera still screens the turn under its Guard mode,
   the document scanner still checks uploads and reads, access control and
   masking still apply, and tool calls stay on the allowlist and checked. With
   the scope guard off and Guard OFF, only the deterministic topic and
   prompt-injection check is skipped.
5. Traces record `scope_guard: false` and the tag `scope:off` when the check
   didn't run.

## Consequences

- A chat user can send off-topic questions and known prompt-injection text to
  the model when the scope guard is off, and without Lakera too when Guard is
  off. The shield icon and its tooltip show that state. This is a demo control,
  not a production setting.
- Any client that can call `/api/chat` can send `scopeGuard: false`. The system
  has no real authentication, so a deployment that must keep this layer needs
  network access control or a reverse proxy, as for the other chat controls.
- Existing clients that don't send the field keep the scope guard on.

## Alternatives

- **Set it in the Console for the whole system:** the Console has no login, and
  one visitor would change the protection of every user. Per-tab matches Guard
  OFF and the Demo setting ([ADR 0019](0019-console-sets-the-system-default.md)).
- **Remove the scope guard:** the deterministic layer still matters when Lakera
  is off, fails, or misses a pattern.
- **Keep it always on:** safer, but the demo couldn't compare the assistant with
  and without the check.
