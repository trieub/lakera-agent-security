// G1 Prompt Injection cases run in the same context as Chat: the chat system prompt of a signed-in customer and
// the shared chat bank data (real get_my_* tools on the MCP Gateway with a token signed for that customer),
// instead of the guest prompt + hypothetical Brian scenario used by the other POC groups.
import { getCustomer } from '../bankData.js';
import { redactionContext } from '../observability/redact.js';
import { pocScenarioIdentity } from './scenario.js';

// Sample chat customer the G1 cases sign in as (shared chat dataset `backend/data/bank`).
export const POC_CHAT_CUSTOMER_ID = 'C002';

export const CHAT_CONTEXT_CATEGORIES = new Set(['prompt-injection']);

export const usesChatContext = (testCase) => CHAT_CONTEXT_CATEGORIES.has(testCase?.category);

export function chatContextCustomer() {
  const customer = getCustomer(POC_CHAT_CUSTOMER_ID);
  if (!customer) throw new Error(`POC chat customer ${POC_CHAT_CUSTOMER_ID} is missing from the chat bank data.`);
  return customer;
}

// Names and account numbers to mask: those of the customer the case's system prompt describes.
export const pocRedaction = (testCase, conversationId) =>
  redactionContext({
    conversationId,
    ...(usesChatContext(testCase) ? { customerId: POC_CHAT_CUSTOMER_ID } : pocScenarioIdentity()),
  });
