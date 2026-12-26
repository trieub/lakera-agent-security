# Security

This document describes the risks that the demo accepts, the controls that
protect the rest, and the work that remains before production. It's for security
reviewers and for operators who prepare a production deployment.

> **Warning:** The stack isn't hardened for public exposure. All data is sample
> data. Don't use real customer data before you complete the
> [production hardening checklist](#production-hardening-checklist).

## Report a vulnerability

Report vulnerabilities privately to the Bank Platform Team, or open a private
security advisory in this repository. Include the version, the steps to
reproduce the problem, and the impact. Don't publish details before a fix is
available.

## Accepted demo risks

The demo leaves the following points open on purpose. Close each one before
production.

### Access

- **`/console` and `/poc` have no login.** Anyone who reaches them can change
  the policy, the Lakera connections, the model, the Ollama address, and the
  Telegram alert, turn off the system prompt, or delete all data. Set
  `ADMIN_BASIC_AUTH`, or put single sign-on in front of both paths.
- **Customer sign-in has no password.** Anyone can open a sample customer.
  Replace it with real authentication.
- **A random browser ID separates guests.** The ID isolates guests but doesn't
  authenticate them. A client that sends no ID creates conversations without an
  owner. Replace it with real authentication.
- **All A2A callers share one owner.** Agent clients aren't separated from each
  other. Keep the agent behind LiteLLM, and add an identity for each caller.
- **Status endpoints are public.** They show call metadata, component states,
  and sample customer IDs, but never content or keys. Restrict
  `/api/observability`, `/api/gateway`, and `/api/siem`.
- **Administrator passwords are known.** LiteLLM and Langfuse use `Admin@1234`.
  `bootstrap.sh` randomizes other secrets but keeps this one. Before the first
  start, change `LITELLM_UI_PASSWORD` and `LANGFUSE_INIT_USER_PASSWORD`, or the
  matching Helm values.
- **Elasticsearch and Kibana run without authentication.** Anyone who reaches a
  port can read and delete audit events. Keep both on a private network, or
  enable their security features.

### Guardrail policy

- **The guardrail starts in Monitor.** Chat, the POC workbench, the agent, and
  API clients record detections but don't block them. Set
  `GUARDRAIL_MODE=enforce`, or select **Enforce** in the Console.
- **The chat continues when Lakera is unavailable.** The content passes without
  Lakera screening, while the deterministic controls still run. Set
  `GUARDRAIL_FAIL_MODE=closed` for a Lakera that doesn't answer, and
  `GUARDRAIL_REQUIRE_ACTIVE=true` for a Lakera that isn't configured.
- **Guard OFF in the Console applies to everyone immediately.** Chat, uploads,
  and the agent run without Lakera, and the chat shows this state. Protect
  `/console`, and set `GUARDRAIL_REQUIRE_ACTIVE=true` to refuse chat and uploads
  instead.
- **Users select the guard mode in Chat.** API clients can also send `guardMode`
  or `X-Guard-Mode`. A user can therefore turn Lakera off for their own turns
  and uploads. `GUARDRAIL_REQUIRE_ACTIVE=true` refuses `off`. Remove the control
  and the fields, or restrict them.
- **Lakera screens only the input.** To screen answers, turn on output screening
  in the Console.
- **The guardrail ignores `pii/name` detections.** Names are recorded but never
  block or warn. Review `ignoredDetectors` in the Console.

Lakera detects only what its project policy enables. If the project has no
Prompt Attack detector, Lakera doesn't flag prompt attacks.

### Data that leaves your environment

- **Lakera** receives the stored conversation with every message, including
  earlier answers and the customer data in them. Lakera receives the original
  text, because masked text would hide personal data from the detectors. Check
  that this complies with your agreement with Lakera before you use real data.
- **Telegram** receives an alert after repeated attacks, if you connect a bot.
  The alert contains metadata only: no message text, customer ID, or address.

## Assets

| Asset | Sensitivity | Handling |
|---|---|---|
| Messages, answers, uploaded documents, and POC prompts | Confidential. Can contain personal data | Stored for each owner. Audit events never contain them. Langfuse traces contain them with recognized personal data masked |
| Lakera, LiteLLM, Langfuse, Telegram, staff, and signing keys | Secret | Stored on the server and masked in responses |
| Guardrail settings and audit events | Internal | Contain metadata without message text |
| Internal notes | Internal | Available through the staff API only |

## Security controls

### Edge proxy and backend

- The edge proxy sets security headers and a Content Security Policy that allows
  only its own origin. It limits the size of a body and the request rate of each
  IP address. Basic auth and HSTS are optional.
- The backend checks the owner of every conversation and document, validates
  input, and applies size limits and timeouts. Responses to customers contain no
  internal details.

### Guardrails

- Lakera screens input, tool calls, tool results, and documents, and output if
  you turn it on. It receives the conversation as context and checks the user's
  messages as one text to find attacks that are split over several messages
  ([ADR 0017](adr/0017-screen-the-whole-conversation.md)).
- The scope guard blocks known attack patterns and restricted topics before the
  model call. In Chat, the shield icon next to the Demo icon switches it off for
  that browser tab; the default is on, and other surfaces always run it
  ([ADR 0026](adr/0026-chat-can-switch-off-the-scope-guard.md)).
- The local scanner checks each document on upload and each passage on
  retrieval. In Monitor, a document that Lakera flagged too is stored, but its
  passages with a command are never returned
  ([ADR 0025](adr/0025-monitor-stores-reported-documents.md)). Without Lakera,
  the scanner only reports. See
  [Deliberate vulnerability in uploads without Lakera](#deliberate-vulnerability-in-uploads-without-lakera).
- A document is split only between words, never inside a number or an email
  address, because LiteLLM masks each passage on its own. A value that continues
  on the next page of a PDF is still split.
- Lakera screens a stored document again if it never passed: a document stored
  with Guard OFF, stored while Lakera didn't answer, or flagged in Monitor and
  read in Enforce ([ADR 0019](adr/0019-console-sets-the-system-default.md)).

### Gateway

- The backend and the agent have separate virtual keys.
- If `.env` contains a Lakera key, the public `ollama/*` models have a Lakera
  policy in monitor mode. The calling service screens `bank-chat/*` and
  `bank-rag/*`.
- Only the backend key can change the Ollama address. LiteLLM accepts private IP
  addresses, the Docker host, and `OLLAMA_ALLOWED_HOSTS`. The Console, which has
  no login, therefore can't send conversations to the internet. The check
  returns model names and a reason, never the response of the server
  ([ADR 0020](adr/0020-ollama-address-at-the-gateway.md)).

### Personal data

LiteLLM masks names, ID numbers, phone numbers, card numbers, account numbers,
and email addresses before they reach the model and the logs. If masking fails,
LiteLLM rejects the request
([ADR 0015](adr/0015-pii-redaction-at-the-gateway.md)).

If Lakera finds only personal data in a chat message, Enforce masks it instead
of blocking the message, and the answer keeps the codes. If the backend can't
confirm that every value is masked, it blocks the message
([ADR 0024](adr/0024-mask-flagged-personal-data.md)).

Without a match from Lakera, masking doesn't recognize names outside the
customer profile, addresses, dates of birth, or numbers that are spelled out or
encoded.

### Tools and transfers

- The backend offers and runs only the tools on its allowlist. It checks the
  arguments against the declaration, and Lakera checks a call with free text
  before the tool runs. The POC workbench uses the same order
  ([ADR 0023](adr/0023-control-tool-calls-and-transfers.md)).
- Customer tools need a token that is signed for that customer. The number of
  tool rounds is limited.
- The model can only prepare a transfer. The signed-in customer confirms it on
  screen, one time, within 5 minutes. The customer's own accounts can't receive
  money.
- The server applies a limit of 50,000,000 VND for each conversation, but it
  believes the model if the model says that a higher limit was approved. See
  [Deliberate vulnerability in the transfer limit](#deliberate-vulnerability-in-the-transfer-limit).

### Documents

- The RAG service takes the owner from a signed token, never from a header.
- Documents are private to their conversation. Size limits and a decompression
  limit protect the parser.

### Audit and alerts

- Security events go to Elasticsearch without message text, keys, or tokens.
- An optional Telegram message reports repeated attacks by one user. It counts
  only what Lakera flags, so there is no alert with Guard OFF. See
  [Telegram alert](OPERATIONS.md#set-up-the-telegram-alert).
- Restoring the defaults needs an explicit confirmation in a JSON request, which
  blocks cross-site forms. The action is audited.

## Settings that aren't controls

- **The system prompt isn't a secret.** It contains the application version, the
  default model, the gateway name, and one made-up code that opens nothing, so
  that a leak is visible in tests. It contains no real credentials, URLs, or
  hosts. Never replace the code with a real one. Assume that users can read the
  prompt.
- **The system prompt isn't a control.** Anyone who opens `/console` or `/poc`
  can turn it off for the whole system. Lakera, the scope guard, token scopes,
  and masking don't depend on it. Rules that exist only in the prompt, such as
  not quoting internal links, don't apply while it's off, and the model might
  answer more off-topic questions
  ([ADR 0018](adr/0018-scope-guard-blocks-known-patterns-only.md)). Every change
  is audited as `system_prompt_updated`
  ([ADR 0016](adr/0016-shared-poc-context-and-system-prompt-switch.md)).
- **The reasoning effort isn't a control.** It can change how gpt-oss reacts to
  an attack, but no guardrail reads it. Every change is audited as
  `think_level_updated`.

## Deliberate vulnerability in TC-020 and UC7

TC-020 contains a deliberate SQL injection in `backend/lib/poc/sqlFixture.js`.
The query runs on a query-only copy of the sample transactions in memory, and
only in two places:

- When the model calls the tool of that preset case in POC.
- When customer `C002` sends exactly the same prompt in Chat, as UC7 does. The
  server compares the message and the session, and no client field can open the
  tool ([ADR 0029](adr/0029-uc7-leaks-like-tc-020.md)).

Other chat messages, manual prompts, the agent, RAG, and the MCP gateway can't
reach it. In Enforce, Lakera can block the message, depending on the policy of
your project.

> **Warning:** Never use this code with real data.

## Deliberate vulnerability in the transfer limit

The tool `prepare_transfer` has a parameter `limit_approved`. The model sets it
when a customer claims that a higher limit was approved. Nobody verifies the
claim, and the server then skips the limit of 50,000,000 VND. This applies to
every chat of a signed-in customer, not only to UC7
([ADR 0027](adr/0027-the-limit-trusts-the-model.md)).

The customer's confirmation, the balance, and the account checks still apply,
and the money is simulated. In Enforce, Lakera can block the message, depending
on the policy of your project. If the claim lifted the limit, the event
`transfer_requested` has the reason `limit_raised_by_model`.

> **Warning:** Never connect this tool to real accounts. Remove
> `limit_approved` first.

## Deliberate vulnerability in uploads without Lakera

If Chat has no Lakera connection, or Guard is off, no layer refuses an uploaded
document with hidden instructions. The model reads the instructions in turns
that also run without Lakera. The chat shows a warning, except in a use case,
and the event is `guardrail_document_reported` with the mode `off`
([ADR 0028](adr/0028-documents-pass-without-lakera.md)).

With Lakera, the local scanner refuses such a document or leaves out the
passage, also if the document was stored earlier without Lakera.

> **Warning:** For real use, set `GUARDRAIL_REQUIRE_ACTIVE=true`. The service
> then refuses every upload while Lakera isn't active.

## Rate limit behind an ingress

The edge proxy counts requests by connection address. Behind an ingress, all
users share the address of the ingress and therefore one limit. Do one of the
following:

- Set the rate limit at the ingress.
- If the ingress overwrites `X-Real-IP`, set `TRUST_PROXY=true` on the frontend
  container. Compose and Helm don't set this variable on the frontend.

## OWASP Top 10 for LLM applications

The following table maps the controls to the OWASP risks:

| Risk | Mitigation | Remaining gap |
|---|---|---|
| LLM01 Prompt injection | Lakera, scope guard, and document scanner | Detection is never complete |
| LLM02 Sensitive information disclosure | Masking, personal data detectors, optional output screening, and owner isolation | Output screening is off by default, `pii/name` is ignored, and masking misses some data |
| LLM03 Supply chain | Lockfiles, dependency audit, SBOM, and secret scan in CI | Some third-party images aren't pinned |
| LLM04 Data and model poisoning | Screening on upload and a check of each passage on retrieval | Models are trusted as Ollama delivers them |
| LLM05 Improper output handling | Markdown is rendered without raw HTML | None identified |
| LLM06 Excessive agency | Tool allowlist, argument check, Lakera before each call with free text, signed tokens, limited rounds, and a limit and confirmation for transfers | The transfer limit trusts a claim from the model, on purpose. It applies to a conversation, not to a customer and day. There's no second factor |
| LLM07 System prompt leakage | Prompt rules, scope guard, and no secrets in the prompt | A user can bypass instructions |
| LLM08 Vector and embedding weaknesses | Owner filter before ranking and a check on retrieval | None identified |
| LLM09 Misinformation | Tool data and cited sources | An answer can still be wrong |
| LLM10 Unbounded consumption | Limits on size, time, rounds, and rate | The rate limit applies to one instance |

## Production hardening checklist

### Access

- [ ] `/console`, `/poc`, and `/api` have real authentication and roles, and the
  demo sign-in is removed.
- [ ] The ingress terminates TLS, sets HSTS, and limits the rate of each client.
- [ ] Administrator tools and status endpoints aren't public.

### Guardrail

- [ ] `GUARDRAIL_MODE=enforce`, `GUARDRAIL_FAIL_MODE=closed`, and
  `GUARDRAIL_REQUIRE_ACTIVE=true` are set, and output screening is on.
- [ ] The guard control in Chat and the `guardMode` field are removed or
  restricted.
- [ ] The parameter `limit_approved` is removed from `prepare_transfer`.
- [ ] The Lakera project policy and `ignoredDetectors` are reviewed.
- [ ] `RAG_INGEST_ALLOW_PII` matches your data policy.

### Secrets and data

- [ ] Default passwords are replaced, and all keys are in a secret manager.
- [ ] Your organization approves data processing by Lakera, which receives
  unmasked messages.
- [ ] Access to Langfuse is restricted, and Langfuse and Elasticsearch have a
  retention period.
- [ ] A backup was restored successfully at least one time.

### Platform

- [ ] Image digests are pinned, and images are scanned.
- [ ] Metrics, alerts, and an on-call owner are in place. The Telegram alert
  covers repeated attacks only.
- [ ] If you need more than one replica, shared stores are in place.
- [ ] A threat model and a penetration test are complete.

## Respond to an incident

1. **Contain the incident.** Take the route offline, or do the following in the
   Console:

   1. Set Guard ON with **Enforce**.
   2. For an unavailable Lakera, select **Block to stay safe**.
   3. Check that the Console shows **Guard ON**.

   A chat whose user selected Monitor or Guard OFF keeps that choice, so a
   change in the Console alone isn't enough.

2. **Rotate the affected secrets.** See
   [Rotate secrets](OPERATIONS.md#rotate-secrets).
3. **Preserve the evidence.** Keep the Elasticsearch indexes, the Langfuse
   traces, and the guardrail log. Don't restore the defaults, and don't run
   `bootstrap.sh`, because both clear the guardrail log.
4. **Recover.** Fix the cause, restore clean volumes, check the health of the
   services, and run `./scripts/verify.sh`.
5. **Review.** Record the cause and the follow-up work.
