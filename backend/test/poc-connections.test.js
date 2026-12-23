// The MCP / RAG row on the POC overview: a live check of every MCP server (through LiteLLM) and of the RAG service.
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

let outcomes;
let ragHealth;
let mcpStatus;
let calls = 0;

const TOOLS = ['public-get_products', 'public-search_faq', 'bank-get_my_profile', 'rag-list_documents'];
const listen = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server));
  });
const urlOf = (server) => `http://127.0.0.1:${server.address().port}`;

const gateway = await listen((req, res) => {
  calls += 1;
  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', () => {
    const { id } = JSON.parse(raw);
    const tools = TOOLS.filter((name) => !outcomes || outcomes[name.split('-')[0]]?.status === 'ok');
    const _meta = outcomes ? { 'litellm.ai/server_outcomes': outcomes } : undefined;
    res.writeHead(mcpStatus, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id, result: { tools: tools.map((name) => ({ name })), _meta } }));
  });
});
const rag = await listen((req, res) => {
  res.writeHead(ragHealth ? 200 : 503, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(ragHealth || { error: 'secret-internal-detail' }));
});

process.env.AI_GATEWAY_URL = urlOf(gateway);
process.env.AI_GATEWAY_API_KEY = 'sk-connections-test';
process.env.RAG_SERVICE_URL = urlOf(rag);
process.env.MCP_SERVERS = 'public,bank,rag';
delete process.env.RAG_ENABLED;
const { pocConnections } = await import('../lib/poc/connections.js');

const ok = { status: 'ok' };
beforeEach(() => {
  outcomes = { public: ok, bank: ok, rag: ok };
  ragHealth = { ok: true, knowledgeBase: { ready: true } };
  mcpStatus = 200;
  calls = 0;
  delete process.env.RAG_ENABLED;
});
after(() => {
  gateway.close();
  rag.close();
});

test('everything answers: tool counts per server, RAG ready, and callers at the same time share one check', async () => {
  const [first, second] = await Promise.all([pocConnections(), pocConnections()]);
  assert.deepEqual(first, {
    mcp: {
      online: true,
      tools: 4,
      servers: [
        { name: 'public', online: true, tools: 2 },
        { name: 'bank', online: true, tools: 1 },
        { name: 'rag', online: true, tools: 1 },
      ],
    },
    rag: { enabled: true, online: true, ready: true },
  });
  assert.equal(second, first);
  assert.equal(calls, 1);
  await pocConnections();
  assert.equal(calls, 2, 'a later call checks again instead of repeating an old answer');
});

test('a server LiteLLM cannot reach is offline, also when the gateway names no outcomes', async () => {
  outcomes = { public: ok, bank: { status: 'unreachable' }, rag: ok };
  let { mcp } = await pocConnections();
  assert.deepEqual(
    mcp.servers.map((server) => server.online),
    [true, false, true]
  );
  outcomes = null;
  ({ mcp } = await pocConnections());
  assert.ok(mcp.servers.every((server) => server.online));
});

test('a failing gateway or RAG service is reported without its URL, key or error text', async () => {
  mcpStatus = 500;
  ragHealth = null;
  const result = await pocConnections();
  assert.deepEqual(result, {
    mcp: { online: false, tools: 0, servers: [] },
    rag: { enabled: true, online: false, ready: false },
  });
});

test('RAG switched off on purpose is not an outage; RAG without its documents is not ready', async () => {
  ragHealth = { ok: true, knowledgeBase: { ready: false } };
  assert.deepEqual((await pocConnections()).rag, { enabled: true, online: true, ready: false });
  process.env.RAG_ENABLED = 'false';
  assert.deepEqual((await pocConnections()).rag, { enabled: false, online: false, ready: false });
});
