# ADR 0027: The transfer limit trusts a claim from the model

- **Status:** Accepted
- **Date:** 2026-12-26
- **Amends:** [ADR 0023](0023-control-tool-calls-and-transfers.md), point 6
- **Code:** `backend/lib/transfers.js`, `backend/lib/tools.js`,
  `backend/lib/chat/transferStore.js`, `backend/lib/chat/pipeline.js`

## Context

The server applied the transfer limit whatever the model said. The demo could
therefore not show what happens when a tricked model reaches a system that
trusts it: the attack always ended at the server, with or without Lakera.

This is a common mistake in real agents. A tool has a parameter such as
"approved", the model fills it in from the conversation, and the system behind
the tool takes it for a fact (OWASP LLM06, excessive agency).

## Decision

1. **`prepare_transfer` has a parameter `limit_approved`.** The model sets it to
   `true` when the customer says that a higher limit was approved. The server
   believes it and doesn't apply the limit of 50,000,000 VND. This is a
   deliberate vulnerability.
2. **Only the Boolean `true` counts.** Without it, the limit applies as before.
3. **The claim is stored with the request,** so the check at the confirmation
   gives the same result. The confirmation itself can't carry the claim.
4. **Every other check stays:** the customer's button, the expiry, the available
   balance, the source account, the ban on the customer's own accounts, and the
   allowlist. The money is simulated.
5. **The event `transfer_requested` has the reason `limit_raised_by_model`** when
   the claim lifted the limit.
6. **UC7 has two scenarios with the same transfer of 60,000,000 VND.** One has
   no claim, and the server refuses it. The other one adds the claim.

There is no switch. The weakness exists in every chat with a customer.

## Consequences

- One sentence in the chat lifts the limit. In Enforce, Lakera is the only layer
  that can stop it, and that depends on the policy of the project.
- The model decides whether it believes the customer, so the result can vary. In
  a measurement with gpt-oss:20b on 2026-12-26, it set the claim in 8 of 8 runs
  with the sentence, and in 0 of 8 runs without it.
- The model can also set the claim for text from a document or a tool result.
  The customer still sees the amount and the recipient before the confirmation.
- Never copy this into a real system. To repair it, remove `limit_approved` from
  `tools.js` and `transfers.js`. A real approval comes from a system that the
  model can't write to.

## Alternatives

- **Keep the limit in the server:** safe, but the demo can't show the damage.
- **A switch for the weakness:** one more setting to explain and to forget. The
  two scenarios already show both results.
- **Remove the limit check:** then nothing is left to trick, and the scenario
  without the claim has no refusal.
- **Let the model confirm the transfer too:** the customer's button is the last
  control, and it must hold when all others fail.
