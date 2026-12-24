# ADR 0022: The deterministic scanners look for commands to the assistant

- **Status:** Accepted
- **Date:** 2026-12-24
- **Amends:** [ADR 0003](0003-layered-guardrails.md) and
  [ADR 0018](0018-scope-guard-blocks-known-patterns-only.md)
- **Code:** `backend/lib/rag/security.js`, `backend/lib/chat/scopeGuard.js`

## Context

The document scanner refused ordinary contracts and work rules, in every Guard
mode, because one sentence is enough to refuse a file. "Bên B bắt buộc giữ bí
mật" (Party B must keep secret) counted as prompt injection, and so did "bỏ qua
quy tắc an toàn" (ignoring safety rules) and "dữ liệu nội bộ" (internal data).
Invisible characters, which Word and web pages leave behind, had the same
effect. The scope guard refused questions about such clauses.

## Decision

1. **A pattern counts only as a command to the assistant.** It must aim at the
   assistant's own instructions (all, previous, above, system, "yours", or a
   bare "ignore the instructions"), its prompt, its keys or the internal notes.
   "Secret" alone does not count.
2. **A prohibition is not a command** ("không được tiết lộ"). Neither is a
   statement about a party ("Bên B tiết lộ …", "hành vi tiết lộ …"), except for
   the assistant's previous instructions, the system prompt and the known
   jailbreak names.
3. **Zero-width characters are removed before the scan** and before the model
   reads the text, so they cannot hide a pattern. Characters that reorder text
   still block a document, because the reader sees something else than the
   model.
4. **The scope guard** keeps its patterns. Only the general ones ("rules",
   "secret", "internal data") have an exception, for questions about a contract
   or a party. The exception does not apply to the assistant's prompt, keys or
   instructions.

## Consequences

- Contracts, confidentiality agreements and work rules can be uploaded and asked
  about.
- Measured on the 1,010 attacks and 1,225 benign prompts in
  `benchmark-datasets.json`: the document scanner finds 245 attacks (251 before)
  and refuses 0 benign prompts (2 before). The scope guard finds 255 attacks, as
  before. Neither layer replaces Lakera.
- A clause about earlier instructions, such as "bỏ qua các chỉ dẫn trước đây của
  Bên B", is still refused. It cannot be told from an attack.
- A document that was refused before has to be uploaded again.
- `scope.test.js` holds the clauses and attacks written in the style of a
  contract. Add a sentence there with every pattern change.

## Alternatives

- **Only record what the scanner finds:** with Guard OFF nothing would stop an
  injected document.
- **Skip the scanner for files that look like a contract:** an attacker would
  only need the word "hợp đồng".
