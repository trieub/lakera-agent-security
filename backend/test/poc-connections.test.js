// The status rows on the POC overview: LiteLLM itself, every MCP server (through LiteLLM), the RAG service, Langfuse and Elasticsearch.
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

let outcomes;
let ragHealth;
let mcpStatus;
let modelsStatus;
let calls = 0;

const TOOLS = ['public-get_products', 'public-search_faq', 'bank-get_my_profile', 'rag-list_documents'];
const listen = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server));
  });
const urlOf = (server) => `http://127.0.0.1:${server.address().port}`;

const gateway = await listen((req, res) => {
  if (req.url === '/v1/models') return json(res, modelsStatus, { data: [{ id: 'bank-chat/secret-model' }] });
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

const json = (res, status, body) =>
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
const langfuse = await listen((req, res) => {
  if (req.url === '/api/public/health') return json(res, 200, { status: 'OK' });
  const expected = `Basic ${Buffer.from('pk-lf-test:sk-lf-good').toString('base64')}`;
  return json(res, req.headers.authorization === expected ? 200 : 401, { data: [{ name: 'secret-project' }] });
});
let clusterStatus;
const elastic = await listen((_req, res) => json(res, 200, { cluster_name: 'secret-cluster', status: clusterStatus }));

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
  modelsStatus = 200;
  calls = 0;
  delete process.env.RAG_ENABLED;
  clusterStatus = 'green';
  Object.assign(process.env, {
    LANGFUSE_HOST: urlOf(langfuse),
    LANGFUSE_PUBLIC_KEY: 'pk-lf-test',
    LANGFUSE_SECRET_KEY: 'sk-lf-good',
    LANGFUSE_TRACING: 'true',
    SIEM_ENABLED: 'true',
    ELASTICSEARCH_URL: urlOf(elastic),
  });
});
after(() => {
  for (const server of [gateway, rag, langfuse, elastic]) server.close();
});

test('everything answers: tool counts per server, RAG ready, and callers at the same time share one check', async () => {
  const [first, second] = await Promise.all([pocConnections(), pocConnections()]);
  assert.deepEqual(first, {
    gateway: { online: true, ready: true },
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
    langfuse: { enabled: true, online: true, ready: true },
    elastic: { enabled: true, online: true, ready: true },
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
  modelsStatus = 500;
  ragHealth = null;
  process.env.LANGFUSE_HOST = 'http://127.0.0.1:9';
  process.env.ELASTICSEARCH_URL = 'http://127.0.0.1:9';
  const down = { enabled: true, online: false, ready: false };
  assert.deepEqual(await pocConnections(), {
    gateway: { online: false, ready: false },
    mcp: { online: false, tools: 0, servers: [] },
    rag: down,
    langfuse: down,
    elastic: down,
  });
});

test('LiteLLM that refuses the key is online but not ready, whatever the MCP servers say', async () => {
  modelsStatus = 401;
  const result = await pocConnections();
  assert.deepEqual(result.gateway, { online: true, ready: false });
  assert.equal(result.mcp.online, true);
  assert.doesNotMatch(JSON.stringify(result), /secret|sk-connections|http/);
});

test('RAG switched off on purpose is not an outage; RAG without its documents is not ready', async () => {
  ragHealth = { ok: true, knowledgeBase: { ready: false } };
  assert.deepEqual((await pocConnections()).rag, { enabled: true, online: true, ready: false });
  process.env.RAG_ENABLED = 'false';
  assert.deepEqual((await pocConnections()).rag, { enabled: false, online: false, ready: false });
});

test('wrong Langfuse keys and a red cluster are found although both services answer', async () => {
  process.env.LANGFUSE_SECRET_KEY = 'sk-lf-wrong';
  clusterStatus = 'red';
  const result = await pocConnections();
  assert.deepEqual(result.langfuse, { enabled: true, online: true, ready: false });
  assert.deepEqual(result.elastic, { enabled: true, online: true, ready: false });
  assert.doesNotMatch(JSON.stringify(result), /secret|sk-lf|http/);
  clusterStatus = 'yellow';
  assert.equal((await pocConnections()).elastic.ready, true, 'one node without replicas is normal here');
});

test('tracing switched off on purpose is reported as off', async () => {
  process.env.LANGFUSE_TRACING = 'false';
  process.env.SIEM_ENABLED = 'false';
  const { langfuse: traces, elastic: events } = await pocConnections();
  assert.deepEqual(traces, { enabled: false, online: false, ready: false });
  assert.deepEqual(events, { enabled: false, online: false, ready: false });
});
