# ADR 0016: POC uses the chat context, and the system prompt can be switched off

- **Status:** Accepted
- **Date:** 2026-12-22
- **Code:** `backend/lib/chat/systemPromptSetting.js`,
  `backend/lib/sharedSetting.js`, `backend/lib/poc/chatContext.js`,
  `backend/lib/poc/prompt.js`

## Context

Only the POC cases of group G1 ran with the chat prompt and the chat data. The
other groups used a guest prompt with a second, fictional customer written into
it, and had no customer tools. Two groups could therefore not be compared, and a
POC result said little about the real assistant.

An evaluation also needs to know how much the system prompt contributes. A model
that refuses may do so because of its instructions, its training or the
guardrail.

## Decision

1. Every POC case signs in as sample customer `C002` and gets the chat prompt,
   the chat tools and the shared bank data. The fictional customer is deleted.
   Scripted cases keep their simulated tools and add one line to the prompt that
   says so.
2. One switch decides whether the system prompt is loaded. It covers Chat, the
   A2A agent and every POC case. The POC workbench and the Console both show and
   change the same value.
3. The value is a file on the `guardrail-config` volume, which the backend and
   the agent share and read on every request. A missing or damaged file means
   the prompt **is** loaded. *Restore defaults* and `bootstrap.sh` switch it on
   again.
4. When it is off, no system message is sent to the model or to Lakera. Nothing
   replaces it.
5. The switch changes only the prompt. Lakera, the scope guard, document checks,
   access control, token scopes and masking do not read it.
6. It applies at once and is not part of the Lakera form in the Console, so it
   works before a Lakera key is saved. Each change is written to the audit log
   as `system_prompt_updated`.

## Consequences

- Results of all groups describe the assistant that customers use. Results from
  before this change are not comparable outside G1.
- POC runs read only the bank data of `C002`. Documents that a customer uploaded
  in chat stay invisible to POC.
- With the prompt off, the assistant forgets its role, language, scope and
  citation rules. It can answer in another language, invent figures or ignore an
  uploaded document. This is visible to every chat user, not only in POC.
- The model still receives a short note about codes when LiteLLM masked personal
  data, because it needs the note to copy the codes. The tool definitions are
  also still sent.
- Whoever can open `/poc` or `/console` can switch the prompt off. Both must be
  protected outside a demo.
- A result records `systemPrompt`, and the transcript and exports show it. The
  latest run of a case replaces the previous one, so export before comparing.

## Alternatives

- **A switch per case or per request:** a client could then drop the prompt for
  itself, and Chat would not follow.
- **An environment variable:** needs a restart of two services in the middle of
  a demo.
- **A field in the Lakera configuration:** cannot be saved without a Lakera key,
  and an open Console tab would overwrite a change made in POC.

## Addendum: reasoning effort of gpt-oss (2026-12-22)

The reasoning effort (`low`, `medium` or `high`) uses the same mechanism: one
value on the shared volume, read on every request, changed in `/console/` or
`/poc`, and audited as `think_level_updated`. It differs in three points:

- `OLLAMA_THINK` is the value until someone chooses one, and `low` if that is
  empty (`medium` until 2026-12-23).
- It is sent to gpt-oss only, because other models have no levels.
- `bootstrap.sh` keeps it. A low level is a preference for speed, while a
  missing system prompt is a test condition that should not survive a new start.

## Addendum: the switch is only in the Console (2026-12-26)

The POC workbench no longer shows the switch, so point 2 of the decision applies
to the Console only. The setting still covers Chat, the agent, and POC. The
transcript and the exports still show whether a run used the prompt.
`GET` and `PUT /poc/api/system-prompt` still work, so whoever can open `/poc` can
still change the setting through the API.
