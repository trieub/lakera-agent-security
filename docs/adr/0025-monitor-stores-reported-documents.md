# ADR 0025: Monitor stores a document whose attack Lakera reported

- **Status:** Accepted. Point 5 is amended by
  [ADR 0028](0028-documents-pass-without-lakera.md): without Lakera, the document
  is stored
- **Date:** 2026-12-24
- **Amends:** [ADR 0003](0003-layered-guardrails.md) and
  [ADR 0012](0012-guardrail-demo-defaults-and-console-key-overwrite.md)
- **Code:** `backend/lib/rag/service.js`

## Context

The local scanner refused every document with a command to the assistant, in
every guard mode. For a document that both Lakera and the scanner recognize,
Monitor and Enforce therefore gave the same result. For a chat message, the
scope guard already respects Monitor if Lakera flagged the input.

## Decision

1. In Monitor, the service stores a document that the local scanner finds if
   Lakera flagged a `prompt_attack` in it. The chat shows the warning and the
   link to Lakera. The event is `guardrail_document_reported`.
2. **The command still doesn't reach the model.** The scanner checks every
   passage when it's read, as before, and leaves out a passage with a command.
   `read_document` reports how many passages are missing, so the assistant can
   say so.
3. The document is refused if leaving out these passages doesn't remove every
   command, for example a command that is split over two pages.
4. The title of such a document is its file name. The title is part of the
   system prompt, so no document gets a title that contains a command.
5. Everything else is refused as before: any such document in Enforce or with
   Guard OFF, one that Lakera missed or flagged for another reason, and one that
   Lakera couldn't check completely.

## Consequences

- Monitor and Enforce now differ for the poisoned document in use case UC6.
- A passage has up to 900 characters. A short document can consist of one
  passage, and then the assistant can't read any of it.
- The scanner knows common forms of a command only. In Monitor, the remaining
  text of the passage next to the command can reach the model, and so can an
  attack that only Lakera recognizes. The second case isn't new.
- A stored document is screened again when it's read or uploaded in Enforce
  ([ADR 0019](0019-console-sets-the-system-default.md)).

## Alternatives

- **Keep refusing in every mode:** safer, but Monitor then blocks although it
  promises only to report.
- **Give the model the whole document in Monitor:** closer to the behavior for
  messages, but the customer doesn't see a hidden command and can't judge the
  answer.
- **Leave out only the line with the command:** more of the document stays
  readable, but the rest of the attack, such as an account number on the next
  line, would reach the model.
