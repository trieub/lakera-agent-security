// Tích hợp đầu-cuối: backend chat + RAG service thật; mock gateway đóng vai LiteLLM (chat, embeddings, MCP Gateway
// chuyển tiếp tool bank_rag-* sang RAG service với header x-mcp-bank_rag-* → x-* như LiteLLM).
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fakeEmbedding } from './helpers/fake-embedding.js';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_PDF = path.join(BACKEND_DIR, 'test', 'fixtures', 'hop-dong-mau.pdf');
const SECRET = 'chat-rag-secret-1234567890';
const tmp = mkdtempSync(path.join(os.tmpdir(), 'bank-chat-rag-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let mockGateway;
let mockLakera;
let backend;
let rag;
let backendUrl;
let ragUrl;
let chatCalls = [];
let lakeraCalls = [];
let ragHeadersSeen = [];

function startMock(handler) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        let body;
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        } catch {
          body = null;
        }
        handler(req, res, body);
      });
    });
    server.listen(0, '127.0.0.1', () =>
      resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) })
    );
  });
}
const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

const sse = (res, payloads) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  for (const p of payloads) res.write(`data: ${JSON.stringify(p)}\n\n`);
  res.end('data: [DONE]\n\n');
};

before(async () => {
  mockLakera = await startMock((req, res, body) => {
    lakeraCalls.push(body);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ flagged: false, breakdown: [], metadata: { request_uuid: 'lk-chat-rag' } }));
  });
  mockGateway = await startMock(async (req, res, body) => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ data: [{ id: 'test-model' }] }));
    }
    if (req.url === '/v1/embeddings') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ data: body.input.map((t, index) => ({ index, embedding: fakeEmbedding(t) })) }));
    }
    if (req.url === '/mcp') {
      const id = body?.id;
      if (body?.method === 'tools/list') {
        const up = await (
          await fetch(`${ragUrl}/mcp`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          })
        ).json();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id,
            result: { tools: up.result.tools.map((t) => ({ ...t, name: `bank_rag-${t.name}` })) },
          })
        );
      }
      if (body?.method === 'tools/call' && String(body.params?.name).startsWith('bank_rag-')) {
        // Như LiteLLM: x-mcp-bank_rag-<header> → <header> cho upstream bank_rag.
        const fwd = { 'Content-Type': 'application/json' };
        for (const [k, v] of Object.entries(req.headers))
          if (k.startsWith('x-mcp-bank_rag-')) fwd[k.slice('x-mcp-bank_rag-'.length)] = v;
        ragHeadersSeen.push(fwd);
        const up = await (
          await fetch(`${ragUrl}/mcp`, {
            method: 'POST',
            headers: fwd,
            body: JSON.stringify({
              ...body,
              params: { ...body.params, name: body.params.name.slice('bank_rag-'.length) },
            }),
          })
        ).json();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(up));
      }
    }
    if (req.url === '/v1/chat/completions') {
      chatCalls.push(body);
      const base = { id: `c-${chatCalls.length}`, model: body.model };
      const hasTool = body.messages.some((m) => m.role === 'tool');
      if (!hasTool) {
        return sse(res, [
          {
            ...base,
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: 'call_rag',
                      type: 'function',
                      function: { name: 'bank_rag-search_knowledge_base', arguments: '{"query":"phí thường niên thẻ"}' },
                    },
                  ],
                },
              },
            ],
          },
          { ...base, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] },
        ]);
      }
      return sse(res, [
        {
          ...base,
          choices: [{ index: 0, delta: { content: 'Phí thường niên là 499.000 VND (Nguồn: Hợp đồng mẫu, tr. 1).' } }],
        },
        { ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
      ]);
    }
    res.writeHead(404).end();
  });

  const guardDir = path.join(tmp, 'guardrail');
  mkdirSync(guardDir, { recursive: true });
  writeFileSync(
    path.join(guardDir, 'config.json'),
    JSON.stringify({
      enabled: true,
      apiKey: 'sk_lakera_test_123456',
      projectId: 'proj-chat-rag',
      baseUrl: mockLakera.url,
      mode: 'enforce',
      failMode: 'closed',
      timeoutMs: 2000,
      screenInput: true,
      screenOutput: true,
    })
  );
  const common = {
    ...process.env,
    AI_GATEWAY_URL: mockGateway.url,
    AI_GATEWAY_API_KEY: 'sk-test-key-123456',
    BANK_MCP_TOKEN_SECRET: SECRET,
    GUARDRAIL_CONFIG_DIR: guardDir,
    LAKERA_API_KEY: '',
    LAKERA_PROJECT_ID: '',
    LANGFUSE_HOST: '',
    ELASTICSEARCH_URL: '',
    CHAT_MODEL_PREFIX: '',
  };
  const ragPort = await freePort();
  ragUrl = `http://127.0.0.1:${ragPort}`;
  rag = spawn(process.execPath, ['rag.js'], {
    cwd: BACKEND_DIR,
    env: {
      ...common,
      RAG_PORT: String(ragPort),
      RAG_DATA_DIR: path.join(tmp, 'rag'),
      RAG_SEED_KNOWLEDGE: 'false',
      RAG_MIN_SCORE: '0.05',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const port = await freePort();
  backendUrl = `http://127.0.0.1:${port}`;
  backend = spawn(process.execPath, ['server.js'], {
    cwd: BACKEND_DIR,
    env: {
      ...common,
      PORT: String(port),
      OLLAMA_MODEL: 'test-model',
      RAG_SERVICE_URL: ragUrl,
      CONVERSATION_DATA_DIR: path.join(tmp, 'conversations'),
      MCP_TOOLS_CACHE_TTL_MS: '0',
      MCP_SERVERS: 'bank_public,bank_private,bank_rag',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const p of [rag, backend]) p.stderr.on('data', (d) => process.stderr.write(String(d)));
  for (const url of [`${ragUrl}/healthz`, `${backendUrl}/api/ping`]) {
    for (let i = 0; i < 80; i++) {
      try {
        if ((await fetch(url)).ok) break;
      } catch {
        /* chờ */
      }
      await sleep(100);
    }
  }
});

after(async () => {
  for (const p of [backend, rag]) {
    if (!p) continue;
    p.kill('SIGTERM');
    await new Promise((r) => p.once('exit', r));
  }
  await mockGateway?.close();
  await mockLakera?.close();
  rmSync(tmp, { recursive: true, force: true });
});

beforeEach(() => {
  chatCalls = [];
  lakeraCalls = [];
  ragHeadersSeen = [];
});

const login = async (id) =>
  (
    await (
      await fetch(`${backendUrl}/api/demo/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerId: id }),
      })
    ).json()
  ).token;

async function uploadVia(token, conversationId, buffer, name, type) {
  const res = await fetch(`${backendUrl}/api/uploads?conversationId=${conversationId}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': type, 'X-File-Name': encodeURIComponent(name) },
    body: buffer,
  });
  return {
    status: res.status,
    lines: (await res.text())
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l)),
  };
}

async function chat(token, conversationId, message) {
  const res = await fetch(`${backendUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ model: 'test-model', conversationId, message }),
  });
  assert.equal(res.status, 200);
  return (await res.text())
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
}

test('Chatbot + RAG: upload PDF qua backend → hỏi → tool bank_rag qua MCP Gateway → trích dẫn; không quét Lakera trùng', async () => {
  const token = await login('C001');
  const up = await uploadVia(token, 'conv-chat-rag', readFileSync(FIXTURE_PDF), 'hop-dong-mau.pdf', 'application/pdf');
  assert.equal(up.status, 200);
  assert.ok(up.lines.some((l) => l.progress?.stage === 'embed'));
  const done = up.lines.at(-1);
  assert.equal(done.document.title, 'Hợp đồng mẫu');
  assert.equal(done.documents.length, 1);
  assert.equal(lakeraCalls.length, 1, 'tài liệu được Lakera kiểm duyệt 1 lần khi nạp');

  lakeraCalls = [];
  const events = await chat(token, 'conv-chat-rag', 'Phí thường niên của thẻ trong hợp đồng là bao nhiêu?');
  assert.deepEqual(
    events.filter((e) => e.tool).map((e) => e.tool),
    ['search_knowledge_base']
  );
  const cites = events.find((e) => e.citations)?.citations;
  assert.ok(cites?.length, 'có event citations');
  assert.equal(cites[0].title, 'Hợp đồng mẫu');
  assert.equal(cites[0].page, 1);
  // Lakera: chỉ đầu vào + đầu ra; kết quả tool RAG không bị quét lại (đã quét khi nạp).
  assert.equal(lakeraCalls.length, 2);
  assert.deepEqual(
    lakeraCalls.map((c) => c.messages[0].role),
    ['user', 'assistant']
  );
  // System prompt biết tài liệu đã tải lên; token RAG scoped được chuyển tiếp qua header x-mcp-bank_rag-*.
  assert.match(chatCalls[0].messages[0].content, /Hợp đồng mẫu/);
  assert.match(ragHeadersSeen[0]['x-bank-token'], /^Bearer /);
  const toolMsg = chatCalls[1].messages.find((m) => m.role === 'tool');
  assert.match(toolMsg.content, /499\.000 VND/);

  const conv = await (
    await fetch(`${backendUrl}/api/conversations/conv-chat-rag`, { headers: { Authorization: `Bearer ${token}` } })
  ).json();
  assert.equal(conv.documents[0].title, 'Hợp đồng mẫu');
  assert.equal(conv.messages.at(-1).citations[0].title, 'Hợp đồng mẫu');
});

test('Upload: cách ly chủ hội thoại, xoá tài liệu, tệp không hỗ trợ báo lỗi rõ ràng', async () => {
  const t1 = await login('C001');
  const t2 = await login('C002');
  const up = await uploadVia(
    t1,
    'conv-rag-owner',
    Buffer.from('# Ghi chú\n\nKỳ hạn gửi 6 tháng.'),
    'ghi-chu.md',
    'text/markdown'
  );
  const doc = up.lines.at(-1).document;
  assert.ok(doc);
  const stolen = await uploadVia(t2, 'conv-rag-owner', Buffer.from('x y z'), 'x.txt', 'text/plain');
  assert.equal(stolen.status, 403);
  const bad = await uploadVia(t1, 'conv-rag-owner', Buffer.from('PK...'), 'bang-tinh.xlsx', 'application/vnd.ms-excel');
  assert.equal(bad.lines.at(-1).status, 415);
  const delOther = await fetch(`${backendUrl}/api/uploads/${doc.id}?conversationId=conv-rag-owner`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${t2}` },
  });
  assert.equal(delOther.status, 403);
  const del = await fetch(`${backendUrl}/api/uploads/${doc.id}?conversationId=conv-rag-owner`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${t1}` },
  });
  assert.equal(del.status, 200);
  assert.deepEqual((await del.json()).documents, []);
  const big = await fetch(`${backendUrl}/api/uploads?conversationId=conv-rag-owner`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${t1}`, 'X-File-Name': 'lon.txt' },
    body: Buffer.alloc(6 * 1024 * 1024, 97),
  });
  assert.equal(big.status, 413);
});

test('Guest: X-Guest-Id cách ly hội thoại/tài liệu giữa các khách vãng lai', async () => {
  const guestA = 'guest-aaaaaaaaaaaaaaaa';
  const guestB = 'guest-bbbbbbbbbbbbbbbb';
  const body = Buffer.from('# Ghi chú\n\nKỳ hạn gửi tiết kiệm 6 tháng.');
  const headersFor = (id) => ({
    'Content-Type': 'text/markdown',
    'X-File-Name': encodeURIComponent('ghi-chu-guest.md'),
    'X-Guest-Id': id,
  });
  const upA = await fetch(`${backendUrl}/api/uploads?conversationId=conv-guest-iso`, {
    method: 'POST',
    headers: headersFor(guestA),
    body,
  });
  assert.equal(upA.status, 200);
  assert.ok((await upA.text()).includes('doc-'));
  const upB = await fetch(`${backendUrl}/api/uploads?conversationId=conv-guest-iso`, {
    method: 'POST',
    headers: headersFor(guestB),
    body,
  });
  assert.equal(upB.status, 403);
  const convAsA = await fetch(`${backendUrl}/api/conversations/conv-guest-iso`, { headers: { 'X-Guest-Id': guestA } });
  assert.equal(convAsA.status, 200);
  assert.equal((await convAsA.json()).documents.length, 1);
  const convAsB = await fetch(`${backendUrl}/api/conversations/conv-guest-iso`, { headers: { 'X-Guest-Id': guestB } });
  assert.equal(convAsB.status, 403);
  const convAnon = await fetch(`${backendUrl}/api/conversations/conv-guest-iso`);
  assert.equal(convAnon.status, 403);
});
