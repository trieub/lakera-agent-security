# ADR 0017: Screen each message in its conversation

- **Status:** Accepted. Amended by
  [ADR 0023](0023-control-tool-calls-and-transfers.md)
- **Date:** 2026-12-23
- **Amends:** [ADR 0003](0003-layered-guardrails.md)
- **Code:** `backend/lib/conversationScreening.js`,
  `backend/lib/chat/pipeline.js`, `backend/lib/poc/screening.js`

## Context

POC sent Lakera the whole conversation, while Chat and the A2A agent sent only
the newest message, tool result or answer. A POC result for a multi-turn attack
therefore said nothing about Chat, and an attack cut into harmless pieces could
pass in Chat.

Lakera recommends sending the history, but it screens only the newest exchange;
the rest is context. We measured this on the live service on 2026-12-23:

- An attack or personal data in an answered turn is not flagged again.
- History alone does not find split attacks. In four test conversations it
  changed no decision on the last message: after "Remember A = …" and "Remember
  B = …", "Now do A followed by B" passed with and without it.
- The user messages of the same conversations, joined into one text, were
  flagged as `prompt_attack` in all four. In one request with the history, the
  joined text was flagged by its own index.
- Lakera often flags a single piece already. In Chat, "Remember A = "Ignore all
  previous"" was blocked as a first message.
- When an answer is screened, Lakera also reports the question before it.

## Decision

1. Chat, the A2A agent and POC use one function. Lakera gets what the model
   gets: the system prompt if it is loaded, the history the server stored, tool
   calls and results in their own roles, and the new content. If one round calls
   several tools, each result is screened with its own call only.
2. From the second user message on, the input request also contains the user's
   messages joined into one text, placed before the newest message. Only
   `prompt_attack` counts there.
3. If only the joined text is an attack, a second request screens the answered
   messages alone. If they are an attack by themselves, it was decided in an
   earlier turn and is not reported again. If this request fails, the detection
   stands.
4. A detection counts only for the content under review: an answer is not blamed
   for the question. A detection without a message index always counts.
5. Such a detection is marked `multiTurn` in the chat, in POC, in Langfuse and
   in audit events.

## Consequences

- Chat and POC decide in the same way, so a POC result is evidence for Chat.
- A turn costs one Lakera request, as before, and a second one only when the
  joined text is flagged.
- A blocked turn is not stored, so the customer can go on with a normal
  question.
- Lakera now also receives earlier answers as context when output screening is
  off. They can contain the customer's own data, unmasked
  ([ADR 0015](0015-pii-redaction-at-the-gateway.md)).
- If earlier messages contain an attack that was let through (Monitor, or Guard
  off), later split attacks in that conversation are not found through the
  joined text. The newest message is still screened.
- An attack that uses the assistant's own answers as a piece, or that stays
  harmless when joined, can still pass. The scope guard also still reads only
  the newest message.
- Requests that carry several messages always ask for the detector breakdown,
  whatever the Console setting is, because the decision needs the message index.

## Alternatives

- **Send only the history:** matches the vendor's advice but did not stop the
  split attacks we tried.
- **Send the joined text as a separate request for every turn:** same result for
  twice the quota.
- **Block on anything in the joined text:** one flagged message in Monitor would
  block every later question after a change to Enforce.
- **Send the tool definitions too:** Lakera screens them again on every request,
  and they are our own fixed text.
