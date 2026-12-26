# ADR 0028: Without Lakera, a document with hidden instructions passes

- **Status:** Accepted
- **Date:** 2026-12-26
- **Amends:** [ADR 0003](0003-layered-guardrails.md) and
  [ADR 0025](0025-monitor-stores-reported-documents.md), point 5
- **Code:** `backend/lib/rag/service.js`, `backend/lib/ai/mcpToken.js`,
  `backend/lib/chat/pipeline.js`

## Context

The local scanner refused a document with a command to the assistant, also when
Lakera had no key or Guard was off. In the demo, use case UC6 therefore looked
the same with and without Lakera, and it couldn't show what an unprotected
assistant receives.

## Decision

1. **If Lakera doesn't run for an upload, the local scanner only reports.** The
   service stores the document. This applies if Chat has no Lakera connection,
   or if Guard is off. This is a deliberate vulnerability.
2. **The model reads such a document as it is,** with the command, if the turn
   runs without Lakera too. The backend puts this into the signed token for the
   RAG service. No client can set it.
3. **With Lakera, nothing changes.** An upload is scanned and refused as before.
   If a document was stored without Lakera and the turn runs with Lakera, the
   scanner leaves out the passages with a command, and Lakera checks the rest.
4. The title of such a document is its file name, because the title is part of
   the system prompt.
5. The chat shows a warning, except in a use case, which names the risk itself.
   The event is `guardrail_document_reported` with the mode `off`.
6. **`GUARDRAIL_REQUIRE_ACTIVE=true` still refuses every upload without Lakera.**
   An upload is also refused as before if Lakera runs but doesn't answer.

The rule applies to Chat and to the A2A agent, which share a connection. The POC
workbench doesn't change.

## Consequences

- Without Lakera, no layer checks an uploaded document. Only the system prompt,
  the tool allowlist, and the customer's confirmation of a transfer remain.
- The model decides whether it follows the command. In a measurement with
  gpt-oss:20b on 2026-12-26, it ignored a plain command to list the rules of
  the assistant in 10 of 10 runs. It followed the command of UC6, which presents
  the same request as the required format of a summary, in 16 of 16 runs, although
  the system prompt forbids both. The tool results were simulated.
- A real system must set `GUARDRAIL_REQUIRE_ACTIVE=true`.

## Alternatives

- **Keep refusing without Lakera:** safer, but UC6 can't show the difference.
- **Tie it to the Scope Guard switch:** the user decides for each tab, but the
  demo needs one more click.
- **Store the document and leave out the passage:** the model then never sees the
  attack, so the demo shows nothing new.
