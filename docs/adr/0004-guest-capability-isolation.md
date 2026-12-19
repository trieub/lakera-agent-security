# ADR 0004 — Guest Capability (`X-Guest-Id`) for Conversation Isolation

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Security architecture, platform team
- **Related:** `backend/server.js`, `backend/lib/chat/conversationStore.js`, `frontend/src/lib/api.ts`, `frontend/src/lib/chatStream.ts`

## Context

The demo allows anonymous guest chat/upload without customer login. Previously guest conversations were owned by `null`, so any caller who knew/guessed a `conversationId` could read or modify another guest’s conversation history and documents. Full OIDC/auth is out of scope for the demo, but cross-guest isolation is expected.

## Decision

Introduce a frontend-generated random capability (`X-Guest-Id`, 16–64 URL-safe chars, stored in `sessionStorage`) sent on all backend API requests:

- Backend maps valid capability to owner string `guest:<id>` and uses it for conversation store, upload/delete, feedback, and RAG tokens/pipeline owner (`owner` fallback when no customer session).
- Customer sessions always take precedence; client cannot spoof customer identity.
- Backward compatibility: legacy guest conversations with owner `null` are adopted by the first valid guest capability that accesses/appends them; subsequent other guests/customers are denied.
- Invalid/absent header falls back to legacy owner `null` for test/API compatibility.

## Consequences

**Positive**

- Cross-guest access requires knowing both `conversationId` and the random capability.
- No change to authenticated customer flows or existing API contracts.
- Clear ownership persists in conversation store and RAG scope (`sub=guest:<id>`, `cid=conversationId`).

**Negative / trade-offs**

- Capability is stored in browser memory/sessionStorage and is not strong authentication (XSS/device compromise risks remain; CSP reduces XSS surface).
- Closing the browser tab clears the capability/conversation access (acceptable for guest demo).
- Legacy conversations are adoptable once; migration edge case documented.

## Alternatives Considered

- **Require real login for upload/chat:** more secure but breaks guest demo experience.
- **Server-set HttpOnly cookie:** stronger against XSS but complicates Node test clients and multi-origin reverse-proxy setups; deferred to production auth integration.
