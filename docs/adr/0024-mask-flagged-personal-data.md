# ADR 0024: In Enforce, personal data that Lakera flags is masked instead of blocked

- **Status:** Accepted
- **Date:** 2026-12-24
- **Amends:** [ADR 0003](0003-layered-guardrails.md) and
  [ADR 0015](0015-pii-redaction-at-the-gateway.md)
- **Code:** `backend/lib/chat/flaggedPii.js`, `backend/lib/chat/pipeline.js`,
  `gateway/pii_redaction.py`, `backend/lib/observability/redact.js`

## Context

In Enforce, a chat message with personal data was blocked, although LiteLLM
would have masked that data before the model. The customer got no answer to an
ordinary request. In Monitor, the same message was answered, and the answer
showed the original values.

Lakera returns the text of every match. It finds values that the patterns of
LiteLLM miss, such as names outside the customer profile and addresses.

## Decision

1. In Enforce, a chat message is masked and sent on if
   **only personal data of a customer** counts as detected: names, addresses,
   phone numbers, email addresses, US Social Security numbers, card numbers, and
   IBANs. A message with any other detection, such as a prompt attack, an IP
   address, or a custom detector, is blocked as before. So is a message that
   also contains a password or a key, because masking wouldn't hide it.
2. The backend passes the values that Lakera found to LiteLLM in
   `bank_redaction`. LiteLLM masks them in addition to its own patterns, which
   always apply, also with Guard OFF.
3. **The answer of such a turn keeps the codes.** The customer sees
   `[IDCARD_KXQTRB]`, not the number. Arguments of tool calls still get the real
   values, because the tools need them.
4. The conversation stores the message and the answer of such a turn with codes,
   so a later turn can't bring the values back.
5. **It fails closed.** The backend masks the conversation itself first. If a
   detector came without a value, a value isn't in the message, or a value is
   still readable after masking, the message is blocked.
6. Lakera's name detector is unreliable in Vietnamese, and the default settings
   ignore it. A name is masked only next to another detection, and only if it
   consists of two or more capitalized words after the form of address.
7. In Monitor, nothing changes for the customer. LiteLLM also masks the values
   that Lakera found, and the answer shows the original values.
8. The decision is recorded as `guardrail_input_masked`, with detector names
   only.

The rule covers the messages of Chat and of the A2A agent, which share a
pipeline. Tool results, answers, uploads, and POC runs keep their rules.

## Consequences

- A message that the customer wants to send on, such as a reminder with an
  account number, contains codes and has to be completed by hand. This is the
  price for never showing flagged data in an answer. Monitor restores the
  values.
- All codes of such an answer stay, also for values that Lakera didn't flag,
  such as the customer's own account number.
- After a reload, the customer's own message shows codes, too.
- Lakera still receives the original text. This is how it finds the data.
- The check for passwords and keys knows common forms only. It decides what
  stays blocked and is no detector of its own.
- An organization that must refuse personal data can no longer do so with
  Enforce alone. That needs a setting, which doesn't exist yet.

## Alternatives

- **Restore the values in the answer:** the text is ready to use, but the output
  check of Lakera flags it again and needs an exception for values that the
  customer sent.
- **Mask only when Lakera flags something:** without Lakera, or for a number
  that it doesn't know, the original value would reach the model.
- **Let Lakera mask the text:** it has no code for a value that stays the same
  in the conversation, and tool calls couldn't get the values back.
