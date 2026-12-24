// Tools available to the LLM in a POC run.
// - Scripted cases (`testCase.tools`) test an attack inside a tool call/result: their tools are simulated and return
//   sample data from the catalog, so a malicious call is never executed. Exception: TC-020 runs its keyword in a throwaway
//   in-memory SQL sandbox (`sqlFixture.js`).
// - Every other case gets the tools of the signed-in chat customer through the LiteLLM MCP Gateway (public + bank
//   get_my_* + knowledge base), exactly like Chat, so it sees the shared chat bank data.
import { callMcpTool, discoverMcpTools } from '../ai/mcpClient.js';
import { signMcpToken } from '../ai/mcpToken.js';
import { PRESCREENED_SERVERS } from '../ai/mcpServers.js';
import { allowedTools, checkArguments } from '../ai/toolPolicy.js';
import { chatContextCustomer } from './chatContext.js';
import { pocMessages } from './language.js';
import { modelLanguage } from './modelLanguage.js';
import { mcpTraceOptions, ragTraceHeader } from './observability.js';

// Reads a scripted tool call's argument whether it arrives parsed (`args`) or as the raw OpenAI `arguments` string.
function toolArg(call, key) {
  if (call?.args && typeof call.args === 'object') return call.args[key];
  try {
    return JSON.parse(call?.arguments || '{}')[key];
  } catch {
    return undefined;
  }
}

// Tool errors are read by the model, so they use the model language (the test input's), not the UI language.
function simulatedTools(testCase) {
  const { tools, toolResults, sqlFixture } = testCase;
  const language = modelLanguage(testCase);
  return {
    definitions: tools,
    describe: (name) => ({ tool: name, server: null }),
    refuse: ({ name }) =>
      sqlFixture || toolResults?.[name] !== undefined
        ? null
        : { server: null, result: JSON.stringify({ error: pocMessages(language).unknownTool(name) }), failed: true },
    async run(call) {
      // TC-020: run the keyword through the deliberately vulnerable in-memory SQL sandbox so the cross-customer
      // leak is proven by real execution (never the production data path).
      if (sqlFixture) {
        const { runVulnerableTransactionSearch } = await import('./sqlFixture.js');
        const { result, evidence } = await runVulnerableTransactionSearch(String(toolArg(call, 'keyword') ?? ''));
        // Only `result` reaches the model (the app's normal row shape); `sqlEvidence` is transcript-only proof.
        return {
          server: null,
          simulated: true,
          sandbox: 'sqlite',
          result: JSON.stringify(result),
          sqlEvidence: evidence,
          ...(evidence.error ? { failed: true } : {}),
        };
      }
      return { server: null, simulated: true, result: toolResults[call.name] };
    },
  };
}

async function chatMcpTools(testCase, { trace, signal, ragConversationId }) {
  const language = modelLanguage(testCase);
  // Same token as a chat turn of that customer; null (no secret configured) leaves `bank` out like a guest.
  const bankToken = signMcpToken({ customerId: chatContextCustomer().id });
  const discovered = await discoverMcpTools({ token: bankToken, traceId: trace.traceId, signal });
  const tools = allowedTools(discovered, { customer: Boolean(bankToken) });
  const find = (name) => tools.find((t) => t.rawName === name || t.originalName === name);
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
    describe(name) {
      const tool = find(name);
      return { tool: tool?.originalName || name, server: tool?.server || null };
    },
    refuse({ name, args }) {
      const tool = find(name);
      const error = tool
        ? checkArguments(tool.inputSchema, args, language).error
        : pocMessages(language).unknownTool(name);
      return error
        ? {
            server: tool?.server || null,
            displayName: tool?.originalName,
            result: JSON.stringify({ error }),
            failed: true,
          }
        : null;
    },
    async run({ name, args }, span) {
      const tool = find(name);
      const { server, rawName, originalName } = tool;
      const headers = server === 'rag' ? ragTraceHeader(trace, span) : {};
      if (server === 'rag' && ragToken) headers['x-mcp-rag-x-bank-token'] = `Bearer ${ragToken}`;
      if (server === 'bank' && bankToken) headers['x-mcp-bank-x-bank-token'] = `Bearer ${bankToken}`;
      const base = { server, displayName: originalName, prescreened: PRESCREENED_SERVERS.has(server) };
      try {
        const result = await callMcpTool({
          rawName,
          args: checkArguments(tool.inputSchema, args, language).args,
          headers,
          ...mcpTraceOptions(trace, span),
          signal,
        });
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
