# ADR 0015: LiteLLM masks personal data for the model and the logs

- **Status:** Accepted
- **Date:** 2026-12-22
- **Code:** `gateway/pii_redaction.py`, `backend/lib/observability/redact.js`,
  `backend/lib/observability/langfuseTracer.js`

## Context

The model received names, phone numbers and account numbers as written, and
Langfuse stored them. Lakera detects personal data but does not give it back
after masking. The options built into LiteLLM 1.114 each miss something:

- **Presidio** restores values, but gives one name different codes in different
  messages, writes the restore table to request metadata, which LiteLLM forwards
  to Langfuse, and turns a stream into a single block.
- **Lakera `mask`** and the **LiteLLM content filter** cannot restore values.
  The content filter has no Vietnamese ID or phone patterns.

## Decision

1. A guardrail of our own in LiteLLM replaces personal data with codes such as
   `[PHONE_KXQTRB]` before the model sees it, and puts the values back in the
   answer and in tool arguments. It covers every chat completion, `bank-chat/*`
   and `ollama/*` alike.
2. One value has one code for a whole conversation. The code is an HMAC under a
   key the backend derives from `BANK_MCP_TOKEN_SECRET` and the conversation ID,
   so codes in two conversations are unrelated.
3. The restore table stays in LiteLLM's memory while the request runs. It is not
   in metadata, headers or logs.
4. Patterns find Vietnamese ID, phone, card and account numbers and email
   addresses. Names come from the profile of the signed-in customer, including
   relatives, and from name fields in tool results. Free-text name detection in
   Vietnamese is too unreliable.
5. The backend masks its own traces with the same codes. Entries LiteLLM logs
   for MCP, agent and embedding calls show only the type, such as `[PHONE]`.
6. **It fails closed.** If masking fails, the request is rejected and its text
   is removed from the failure log. Model APIs without masking (`/v1/responses`,
   `/v1/messages`, `/v1/completions`) answer `400`. A request cannot switch it
   off.
7. **Lakera keeps the original text.** Masking first would hide personal data
   from its detectors and change what the POC G3 cases measure.

It is registered through `litellm_settings.callbacks`, not `guardrails.yaml`,
because that file is loaded only when Lakera has a key.

## Consequences

- Lakera is an external service and still receives personal data. This decision
  protects the model and the logs, not that path.
- The model cannot reason about a masked value, for example count its digits or
  address a customer by first name only.
- Not masked: names of people outside the profile, addresses, dates of birth,
  account numbers that never appear next to a word such as "STK", and numbers
  spelled out or encoded.
- Embedding input is not masked, because search needs the words as written. The
  embedding model runs on the same Ollama.
- Conversation history, uploaded documents and the vector store keep the
  original text.
- The masker exists twice, in Python and JavaScript. One file of test cases
  keeps them equal.
- `main-stable` may change LiteLLM's hooks. `./scripts/verify.sh --docker`
  checks the behavior in the real image.

## Alternatives

- **Mask in the backend only:** other LiteLLM clients would stay unprotected,
  and masking would depend on each caller.
- **Mask before Lakera:** rejected for now, see decision 7. Reconsider it if
  Lakera must not process personal data.
- **Random codes per request:** one value would change its code between turns
  and between log entries.
