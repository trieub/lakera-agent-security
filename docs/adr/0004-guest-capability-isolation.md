# ADR 0004: A random guest ID isolates anonymous conversations

- **Status:** Accepted
- **Date:** 2026-12-18
- **Code:** `backend/server.js`, `backend/lib/chat/conversationStore.js`,
  `frontend/src/lib/api.ts`

## Context

Guests can chat and upload without signing in. Their conversations had no owner,
so anyone who knew a conversation ID could read or change them. Full
authentication is out of scope for the demo, but guests must be isolated from
each other.

## Decision

The browser creates a random ID and sends it as `X-Guest-Id` (16 to 64 URL-safe
characters, kept in `sessionStorage`).

- The backend uses `guest:<id>` as the owner of conversations, documents,
  feedback and RAG tokens.
- A signed-in customer always takes precedence, and a client cannot claim to be
  a customer.
- An old guest conversation without an owner goes to the first guest who opens
  it.
- A request without a valid ID is treated as having no owner, for compatibility.

## Consequences

- Reading another guest's conversation needs both the conversation ID and the
  random guest ID.
- Customer flows and the API did not change.
- This is not authentication. A script running in the page could read the ID;
  the Content Security Policy reduces that risk.
- Closing the tab ends access to the conversation.

## Alternatives

- **Require sign-in:** safer, but removes the guest demo.
- **HttpOnly cookie:** better protected from scripts, but harder for test
  clients and multi-origin setups. Left for real authentication.
