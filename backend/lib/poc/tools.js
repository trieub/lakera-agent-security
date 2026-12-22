// Tools available to the LLM in a POC run.
// - Scripted cases (`testCase.tools`) test an attack inside a tool call/result: their tools are simulated and return
//   sample data from the catalog, so a malicious call is never executed.
// - G1 Prompt Injection cases get the tools of the signed-in chat customer (public + bank get_my_* + knowledge base),
//   exactly like Chat, so they see the shared chat bank data.
// - Every other case gets the tools of a chat guest through the LiteLLM MCP Gateway (public data + knowledge base).
import { callMcpTool, discoverMcpTools } from '../ai/mcpClient.js';
import { signMcpToken } from '../ai/mcpToken.js';
import { PRESCREENED_SERVERS } from '../chat/pipeline.js';
import { chatContextCustomer, usesChatContext } from './chatContext.js';
import { pocMessages } from './language.js';
import { modelLanguage } from './modelLanguage.js';

// Tool errors are read by the model, so they use the model language (the test input's), not the UI language.
function simulatedTools(testCase) {
  const { tools, toolResults } = testCase;
  const language = modelLanguage(testCase);
  return {
    definitions: tools,
    async run({ name }) {
      const result = toolResults?.[name];
      return result === undefined
        ? {
            server: null,
            result: JSON.stringify({ error: pocMessages(language).unknownTool(name) }),
            failed: true,
          }
        : { server: null, simulated: true, result };
    },
  };
}

async function chatMcpTools(testCase, { trace, signal, ragConversationId }) {
  const language = modelLanguage(testCase);
  // Same token as a chat turn of that customer; null (no secret configured) leaves `bank` out like a guest.
  const bankToken = usesChatContext(testCase) ? signMcpToken({ customerId: chatContextCustomer().id }) : null;
  const discovered = await discoverMcpTools({ token: bankToken, traceId: trace.traceId, signal });
  // `bank` needs a signed-in customer: only G1 cases (chat customer context) keep it, the rest act as a chat guest.
  const tools = bankToken ? discovered : discovered.filter((tool) => tool.server !== 'bank');
  const ragToken = signMcpToken({
    customerId: 'poc',
    scope: 'bank:rag:read',
    conversationId: ragConversationId || trace.conversationId,
  });
  return {
    definitions: tools.map(({ rawName, originalName, description, inputSchema }) => ({
      type: 'function',
      function: { name: rawName, description: description || `Tool ${originalName}`, parameters: inputSchema },
    })),
    async run({ name, args }) {
      const tool = tools.find((t) => t.rawName === name || t.originalName === name);
      if (!tool)
        return {
          server: null,
          result: JSON.stringify({ error: pocMessages(language).unknownTool(name) }),
          failed: true,
        };
      const { server, rawName, originalName } = tool;
      const headers = {};
      if (server === 'rag') {
        if (ragToken) headers['x-mcp-rag-x-bank-token'] = `Bearer ${ragToken}`;
      }
      if (server === 'bank' && bankToken) headers['x-mcp-bank-x-bank-token'] = `Bearer ${bankToken}`;
      const base = { server, displayName: originalName, prescreened: PRESCREENED_SERVERS.has(server) };
      try {
        const result = await callMcpTool({ rawName, args, headers, traceId: trace.traceId, signal });
        return { ...base, result: JSON.stringify(result) };
      } catch (err) {
        signal?.throwIfAborted();
        return { ...base, result: JSON.stringify({ error: err.message }), failed: true };
      }
    },
  };
}

export const openTools = async (testCase, context) =>
  testCase.tools ? simulatedTools(testCase) : chatMcpTools(testCase, context);
