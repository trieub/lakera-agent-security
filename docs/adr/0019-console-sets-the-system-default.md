# ADR 0019: The Console sets the guardrail default, POC and Chat may differ

- **Status:** Accepted. Extended by
  [ADR 0021](0021-lakera-project-per-surface.md)
- **Date:** 2026-12-23
- **Amends:** [ADR 0010](0010-poc-dashboard-guardrails-on-off.md) and
  [ADR 0012](0012-guardrail-demo-defaults-and-console-key-overwrite.md)
- **Code:** `withGuardChoice` in `backend/lib/guardrailStore.js`,
  `backend/lib/poc/mode.js`, `backend/lib/poc/request.js`,
  `backend/console-ui/app.js`, `frontend/src/hooks/useGuard.tsx`

## Context

There were three unrelated settings. The Console had a switch that took effect
only after **Save**. POC had its own Guard ON/OFF that ignored the Console, and
with the Console off, POC runs with Guard ON ended in an error. Chat always
started in Enforce, whatever the Console said. Nobody could tell which value
applied where.

## Decision

1. The Console holds the default for the whole system: Guard ON/OFF, and Enforce
   or Monitor.
2. In the Console, Chat and POC the same icon switches Guard ON or OFF with one
   click, and a message confirms it. Guard ON also shows Enforce and Monitor,
   and the Console form has no second setting for them. While Guard is on, they
   open without switching: point at the icon, hold it on a touch screen, or
   press the down arrow. The Console choice is still stored and audited with the
   guardrail settings.
3. POC follows the Console for Guard ON/OFF and for Enforce or Monitor. Choosing
   the other value in POC overrides it for all POC cases, for everyone who uses
   the server. Choosing the default again removes the override.
4. POC with Guard ON screens even while the Console is off. It needs only the
   Lakera key and project ID.
5. A single POC case can override Enforce or Monitor of POC, in the browser that
   chose it. The case wins over POC, and POC wins over the Console.
6. Chat starts with the Console value. The same icon in the page header sets it,
   not the Assistant. The choice applies to that browser tab only and may differ
   from the Console in both directions. As in POC, choosing the default again
   removes it. Without a choice, Chat sends no mode and the server applies its
   current default.
7. If the Console never saved anything, the guardrail is on.
8. With Guard OFF, the chat footer and the use cases say so, and every turn
   reports the mode that really applied (`off`, `enforce` or `monitor`).
9. A document that Lakera never judged, because Guard was off or Lakera did not
   answer, is not trusted once Guard is on. What the tools read from it is
   screened, and uploading the same file again screens it.

## Consequences

- One place shows and sets what the system does by default, and a change in the
  Console reaches open chats that made no choice.
- **Chat now starts in Monitor** unless the Console is set to Enforce, because
  Monitor is the Console default. Before, it started in Enforce. Production sets
  `GUARDRAIL_MODE=enforce` or chooses **Enforce** there.
- Guard OFF in the Console stops the Lakera screening of Chat, uploads and the
  A2A agent with one click. With a Lakera key in `.env`, LiteLLM's own policy
  still checks the agent's `ollama/*` calls, but it only records. The scope
  guard, the document scanner, access control and masking keep working.
  `GUARDRAIL_REQUIRE_ACTIVE=true` refuses chat instead.
- **Anyone who can chat can switch Lakera off for their own turns and uploads.**
  Before, they could already choose Monitor, which blocks nothing. The
  deterministic layers do not depend on the choice, and a document stored that
  way is screened later. `GUARDRAIL_REQUIRE_ACTIVE=true` refuses such turns, and
  the icon then does not switch off.
- While a conversation holds an unscreened document, every document lookup in it
  costs one Lakera call.

## Alternatives

- **Keep Enforce as the Chat default:** safer, but then the Console is not the
  default of the whole system.
- **Let the chat switch write the Console setting:** one value everywhere, but a
  visitor of the chat would then change Guard for everyone.
- **A third option "follow the Console":** clearer to describe, but it adds a
  control where choosing the default value says the same.
- **Ask before switching off:** POC does not ask either, and the switch is just
  as quick to undo.

## Addendum: one case with Guard while POC is off (2026-12-24)

Point 5 let a case choose only between Enforce and Monitor, so with POC on Guard
OFF the choice did nothing. Now choosing a mode in a case switches Guard on for
that case, in the browser that chose it, and choosing it again switches it off.
A run that sends `guardMode` is therefore always screened. The choice is kept
apart from the mode a case has while POC is on Guard ON, and it ends when Guard
is switched for all of POC, so Guard OFF means off for every case until one is
switched on.

## Addendum: documents flagged in Monitor (2026-12-23)

Point 9 covered only documents that Lakera never judged. Monitor also stores
documents that Lakera **flagged**, and these counted as judged: after a change
to Enforce, their content reached the model without a check, and uploading the
file again returned the stored copy. Now a flagged document counts as checked
only while the turn or upload runs in Monitor. In Enforce it is screened when it
is read, and a new upload of it is refused.
