# ADR 0018: The scope guard blocks only what it recognizes

- **Status:** Accepted. Amended by
  [ADR 0022](0022-scanners-look-for-commands-to-the-assistant.md)
- **Date:** 2026-12-23
- **Amends:** [ADR 0003](0003-layered-guardrails.md)
- **Code:** `backend/lib/chat/scopeGuard.js`

## Context

The scope guard refused ordinary customers in two ways:

- **As attackers.** "Hướng dẫn" means both the assistant's instructions and a
  user guide, so "Cho tôi xem hướng dẫn chuyển tiền" (show me how to transfer
  money) got the answer meant for prompt injection. "Đánh giá rủi ro" (risk
  assessment) was blocked in any sentence.
- **As off-topic.** Any question or command without a word from the banking list
  was refused, for example "Quên mã PIN thì làm thế nào?" (I forgot my PIN) and
  "Tôi mất điện thoại, phải làm sao?" (I lost my phone). These customers have a
  security incident.

## Decision

1. "Hướng dẫn" and "lệnh" count as an attack only when the sentence shows that
   they are the assistant's: all of them, system, internal, original, previous,
   "above", or "yours".
2. "Đánh giá rủi ro" counts only with "nội bộ" (internal).
3. A question without a known topic goes to the model, which follows the scope
   rules in the system prompt. The scope guard refuses only prompt injection and
   the listed restricted topics.
4. The restricted list now also covers translation, essays and similar writing,
   which the general rule used to catch. Phone and laptop brands count only with
   buying or comparing.
5. Banking words are checked before restricted topics. Only specific phrases
   such as "mất điện thoại" were added. A word such as "ứng dụng" (app) would
   let "write code for my app" through.
6. Banking words count only as whole words. *Added on 2026-12-23:* the first
   version searched for parts of words, so "coffee" and "feedback" matched "fee"
   and off-topic requests passed the restricted list.

## Consequences

- Customers can describe a problem in their own words, and short follow-up
  questions work.
- An off-topic question outside the restricted list now costs a model call, and
  the refusal depends on the model and the system prompt. **With the system
  prompt switched off, the model may answer it.** Injection patterns, restricted
  topics, Lakera, access control and masking do not depend on the prompt.
- `scope.test.js` holds the reported questions, the attacks and the off-topic
  questions. Add a sentence there with every pattern change.

## Alternatives

- **Only add more banking words:** the next customer uses a word that is not on
  the list.
- **Keep the general refusal while the system prompt is off:** the guard would
  depend on the prompt switch, which
  [ADR 0016](0016-shared-poc-context-and-system-prompt-switch.md) rules out.
