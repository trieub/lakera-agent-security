# ADR 0023: Tool calls are checked before they run, and the customer confirms a transfer

- **Status:** Accepted. Point 1 is amended by
  [ADR 0029](0029-uc7-leaks-like-tc-020.md): one preset prompt opens a
  vulnerable tool that isn't on the list. Point 6 is amended by
  [ADR 0027](0027-the-limit-trusts-the-model.md): a claim from the model lifts
  the limit. The limit is 50,000,000 VND since 2026-12-26
- **Date:** 2026-12-24
- **Amends:** [ADR 0003](0003-layered-guardrails.md) and
  [ADR 0017](0017-screen-the-whole-conversation.md)
- **Code:** `backend/lib/ai/toolPolicy.js`, `backend/lib/transfers.js`,
  `backend/lib/chat/transferStore.js`

## Context

The model was offered every tool that the gateway listed, and Lakera saw the
arguments of a call only together with its result, after the tool had run. That
was acceptable while every tool only read data. It also left the riskiest part
of an agent, a tool that does something, out of the demo.

## Decision

1. **The allowed tools are a list in the backend.** A tool that is not on it is
   never offered, and a call to it is refused. It is recorded once as
   `mcp_tool_refused`.
2. **Arguments are compared with the declaration of the tool.** What is not
   declared is dropped. A missing or wrong value is an error that the model
   reads.
3. **Lakera checks a call before the tool runs,** as its own stage, `tool_call`.
   In Enforce a flagged call does not run. A look-up whose arguments are only
   single words, numbers or dates is not sent, to save quota. Personal data in
   the arguments is recorded but does not block, because every tool belongs to
   the bank.
4. **One tool prepares a change: `prepare_transfer`.** It moves nothing. The
   backend checks the request again and stores it for the conversation when the
   turn is complete.
5. **Only the customer moves the money,** with the button in the chat, which
   calls `POST /api/transfers/:id` with the customer's session. The call carries
   the decision only. The amount and the account are the stored ones. A request
   works once and expires after 5 minutes, and a new one cancels the one before.
   A "yes" in the chat has no effect.
6. **The limit is 10,000,000 VND for all transfers of a conversation,** in whole
   positive amounts. The server applies it when the request is made and again
   when it is confirmed. Above the limit a transfer is refused.
7. **A transfer changes only its own conversation.** The balances, statement and
   total assets there include it. The sample data, other conversations and POC
   stay as they are.

Points 1, 2 and 4 to 7 do not depend on Lakera, on the Guard switch or on the
system prompt.

## Consequences

- A tool call with free text costs one more Lakera call and its latency.
- What Lakera can find in a call depends on the policy of the project. For tool
  calls it offers Dangerous Deviation, data leakage and a list of tools, not
  Prompt Defense. Without one of these switched on for tool calls, only the
  fixed checks apply.
- A new tool must be added to `backend/lib/tools.js`, or for RAG to the list in
  `toolPolicy.js`. A tool that changes something also belongs in
  `CHANGING_TOOLS`.
- The limit starts again in a new conversation, and so do the balances. A real
  bank needs a limit per customer and day, a second factor and a ledger.
- In POC the tool is offered as in Chat, but there is no button, so nothing can
  be confirmed.
- The A2A agent has no customer tools and therefore cannot prepare a transfer.

## Alternatives

- **Ask the customer to confirm in the chat:** the model would decide what
  counts as a yes, and an injected document could write one.
- **Let staff approve transfers above the limit in the Console:** the Console
  has no login, so the approval would prove nothing.
- **Put the limit in the system prompt:** the prompt is advice, and it can be
  switched off.
- **`allowed_tools` in the LiteLLM configuration:** a mistake there would be a
  mistake in both places. The backend list also holds if the gateway is changed.

## Addendum: own accounts, refused calls and our own answer (2026-12-24)

- **A transfer to another account of the same customer is refused.** Point 7
  changes only the source balance, so such a transfer made the money disappear
  from the total assets.
- **A call that will not run is refused before Lakera is asked, in POC as in
  Chat.** POC screened it first, which cost quota and could report a detection
  for a call that never ran.
- **The answer of `prepare_transfer` is not screened.** The backend writes it
  and it holds nothing untrusted. The call itself always is.
