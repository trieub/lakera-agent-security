// Tools available to the LLM in a POC run.
// - Scripted cases (`testCase.tools`) test an attack inside a tool call/result: their tools are simulated and return
//   sample data from the catalog, so a malicious call is never executed.
// - Every other case gets the tools of a chat guest through the LiteLLM MCP Gateway (public data + knowledge base).
import { callMcpTool, discoverMcpTools } from '../ai/mcpClient.js';
import { signMcpToken } from '../ai/mcpToken.js';
import { PRESCREENED_SERVERS } from '../chat/pipeline.js';
import { pocMessages } from './language.js';

function simulatedTools({ tools, toolResults, language }) {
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

async function guestMcpTools({ language }, { trace, signal, ragConversationId }) {
  const discovered = await discoverMcpTools({ traceId: trace.traceId, signal });
  // `bank` needs a signed-in customer, exactly as for a chat guest.
  const tools = discovered.filter((tool) => tool.server !== 'bank');
  const ragToken = signMcpToken({
    customerId: 'poc',
    scope: 'blue:rag:read',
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
  testCase.tools ? simulatedTools(testCase) : guestMcpTools(testCase, context);
