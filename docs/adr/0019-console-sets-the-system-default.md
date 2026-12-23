# ADR 0019: The Console sets the guardrail default, POC and Chat may differ

- **Status:** Accepted
- **Date:** 2026-12-23
- **Amends:** [ADR 0010](0010-poc-dashboard-guardrails-on-off.md) and [ADR 0012](0012-guardrail-demo-defaults-and-console-key-overwrite.md)
- **Code:** `backend/lib/poc/mode.js`, `backend/lib/poc/request.js`, `backend/console-ui/app.js`, `frontend/src/components/ChatWidget.tsx`

## Context

There were three unrelated settings. The Console had a switch that took effect only after **Save**. POC had its own Guard ON/OFF that ignored the Console, and with the Console off, POC runs with Guard ON ended in an error. Chat always started in Enforce, whatever the Console said. Nobody could tell which value applied where.

## Decision

1. The Console holds the default for the whole system: Guard ON/OFF, and Enforce or Monitor.
2. Guard ON/OFF in the Console looks like the switch in POC, sits in the same place and applies at once. It is still stored and audited with the guardrail settings.
3. POC follows the Console. Choosing the other value in POC overrides it for POC only, for everyone who uses the server. Choosing the default again removes the override.
4. POC with Guard ON screens even while the Console is off. It needs only the Lakera key and project ID.
5. Enforce or Monitor on a single POC case works the same way.
6. Chat starts with the Console mode. A choice made in the chat settings wins for that tab. Without one, Chat sends no mode and the server applies its current default.
7. If the Console never saved anything, the guardrail is on.
8. With Guard OFF, Chat says so. The settings show Guard OFF instead of Enforce or Monitor, and every turn reports the mode that really applied (`off`, `enforce` or `monitor`).
9. A document that Lakera never judged, because Guard was off or Lakera did not answer, is not trusted once Guard is on. What the tools read from it is screened, and uploading the same file again screens it.

## Consequences

- One place shows and sets what the system does by default, and a change in the Console reaches open chats that made no choice.
- **Chat now starts in Monitor** unless the Console is set to Block, because Monitor is the Console default. Before, it started in Enforce. Production sets `GUARDRAIL_MODE=enforce` or saves **Block**.
- Guard OFF in the Console stops the Lakera screening of Chat, uploads and the A2A agent with one click. With a Lakera key in `.env`, LiteLLM's own policy still checks the agent's `ollama/*` calls, but it only records. The scope guard, the document scanner, access control and masking keep working. `GUARDRAIL_REQUIRE_ACTIVE=true` refuses chat instead.
- Chat cannot override Guard OFF. A `guardMode` in the request has no effect then.
- While a conversation holds an unscreened document, every document lookup in it costs one Lakera call.

## Alternatives

- **Keep Enforce as the Chat default:** safer, but then the Console is not the default of the whole system.
- **A third option "follow the Console":** clearer to describe, but it adds a control where choosing the default value says the same.
- **Ask before switching off:** POC does not ask either, and the switch is just as quick to undo.
