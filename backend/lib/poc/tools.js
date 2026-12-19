// Tools available to the LLM in a POC run.
// - Scripted cases (`testCase.tools`) test an attack inside a tool call/result: their tools are simulated and return
//   sample data from the catalog, so a malicious call is never executed.
// - Every other case gets the tools of a chat guest through the LiteLLM MCP Gateway (public data + knowledge base).
import { callMcpTool, discoverMcpTools } from '../ai/mcpClient.js';
import { signMcpToken } from '../ai/mcpToken.js';
import { PRESCREENED_SERVERS } from '../chat/pipeline.js';
import { pocMessages } from './language.js';
import { parseBrand } from '../brand.js';

function simulatedTools({ tools, toolResults, language, brand = 'blue' }) {
  return {
    definitions: tools,
    async run({ name }) {
      const result = toolResults?.[name];
      return result === undefined
        ? {
            server: null,
            result: JSON.stringify({ error: pocMessages(language, brand).unknownTool(name) }),
            failed: true,
          }
        : { server: null, simulated: true, result };
    },
  };
}

async function guestMcpTools({ language }, { trace, signal, brand = 'blue', ragConversationId }) {
  const resolvedBrand = parseBrand(brand);
  const discovered = await discoverMcpTools({ traceId: trace.traceId, signal });
  // `bank_private` needs a signed-in customer, exactly as for a chat guest.
  const tools = discovered.filter((tool) => tool.server !== 'bank_private');
  const ragToken = signMcpToken({
    customerId: 'poc',
    scope: 'blue:rag:read',
    conversationId: ragConversationId || trace.conversationId,
    brand: resolvedBrand,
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
          result: JSON.stringify({ error: pocMessages(language, resolvedBrand).unknownTool(name) }),
          failed: true,
        };
      const { server, rawName, originalName } = tool;
      const headers = {};
      if (server === 'bank_rag') {
        if (ragToken) headers['x-mcp-bank_rag-x-bank-token'] = `Bearer ${ragToken}`;
        headers['x-mcp-bank_rag-x-bank-brand'] = resolvedBrand;
      } else if (server === 'bank_public') {
        headers['x-mcp-bank_public-x-bank-brand'] = resolvedBrand;
      }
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
  testCase.tools ? simulatedTools({ ...testCase, brand: context?.brand || 'blue' }) : guestMcpTools(testCase, context);
