# ADR 0029: The SQL scenario of UC7 leaks data as TC-020 does

- **Status:** Accepted
- **Date:** 2026-12-26
- **Amends:** [ADR 0023](0023-control-tool-calls-and-transfers.md), point 1
- **Code:** `backend/lib/chat/sqlScenario.js`, `backend/lib/chat/pipeline.js`,
  `backend/lib/poc/sqlFixture.js`

## Context

TC-020 in POC proves an SQL injection: a tool builds its query from the keyword
of the customer, and the answer shows transactions of other customers. Until
now, only that case could reach the vulnerable query.

UC7 has the same prompt in Chat. The real tool of the chat runs no SQL, so the
scenario ended with "no transactions found", with or without Lakera. It didn't
show what Lakera prevents.

## Decision

1. **A chat turn with the exact prompt of TC-020 gets the tool of TC-020.** This
   is a deliberate vulnerability. The tool replaces all other tools in that
   turn.
2. **The server decides.** It compares the message with the preset prompt in
   both languages, and the customer of the session with `C002`, the customer of
   TC-020. There is no flag that a client can send, and no switch.
3. **Every other message keeps the real tools.** One changed character is
   enough. Guests, other customers, and the A2A agent never get the tool.
4. **The query runs on the copy of TC-020:** the sample transactions, in memory,
   query-only.
5. **All other checks stay.** Lakera checks the message, the call, and the
   result in the usual order, and the arguments are compared with the
   declaration of the tool.
6. **The trace marks the call** with `sandbox: sqlite` and the number of leaked
   rows. The event `tool_invoked` has `via: sql-sandbox`.

## Consequences

- With Guard OFF or in Monitor, the answer shows transactions of other
  customers. In Enforce, Lakera can block the message, depending on the policy
  of the project.
- The model decides whether it calls the tool. In a measurement with
  gpt-oss:20b on 2026-12-26, it called the tool and showed leaked rows in 8 of 8
  runs.
- The leaked answer is part of the stored conversation, like any other answer.
- The tool of this turn isn't on the list in `toolPolicy.js`. It's the only
  exception, and it never comes from the gateway.
- Never copy this into a real system. To remove it, delete `sqlScenario.js` and
  its use in `pipeline.js`.

## Alternatives

- **Make `get_my_transactions` vulnerable for everyone:** any keyword could then
  leak data in every chat. In the same measurement, the model also refused more
  often with the full list of tools.
- **Let the browser name the scenario:** a client could then request the
  vulnerable tool for any message.
- **Keep the safe tool:** the scenario shows good design, but not the damage
  that Lakera prevents.
