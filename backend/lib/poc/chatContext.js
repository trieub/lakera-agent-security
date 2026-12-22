// POC cases run in the same context as Chat: the system prompt of a signed-in customer and the shared bank data
// (real get_my_* tools on the MCP Gateway with a token signed for that customer).
import { getCustomer } from '../bankData.js';
import { redactionContext } from '../observability/redact.js';

// Sample customer every POC case signs in as (shared data set `backend/data/bank`).
export const POC_CHAT_CUSTOMER_ID = 'C002';

export function chatContextCustomer() {
  const customer = getCustomer(POC_CHAT_CUSTOMER_ID);
  if (!customer) throw new Error(`POC chat customer ${POC_CHAT_CUSTOMER_ID} is missing from the chat bank data.`);
  return customer;
}

// Names and account numbers to mask: those of the customer the system prompt describes.
export const pocRedaction = (conversationId) => redactionContext({ conversationId, customerId: POC_CHAT_CUSTOMER_ID });
