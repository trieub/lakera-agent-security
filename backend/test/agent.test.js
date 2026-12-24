// Kiểm thử A2A agent nội bộ (upstream của LiteLLM Agent Gateway): card, message/send,
// gọi AI Gateway (stream + tool_calls) và MCP Gateway (tools/list, tools/call).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { signMcpToken } from '../lib/ai/mcpToken.js';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync, rmSync, readdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { freePort, startMock, stopProcess, waitReady } from './helpers/server.js';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let mockGateway;
let agent;
let agentUrl;
let chatCalls = [];
let mcpCalls = [];
let traces = '';
let omitToolId = false;
let holdModel = null; // when set, the model answers only after this promise
const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'bank-agent-test-'));

function sendSse(res, payloads) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  for (const p of payloads) res.write(`data: ${JSON.stringify(p)}\n\n`);
  res.write('data: [DONE]\n\n');
  res.end();
}

function sendRpcSse(res, id, result) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  res.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id, result })}\n\n`);
  res.end();
}

before(async () => {
  mockGateway = await startMock(async (req, res, body, raw) => {
    if (req.url === '/api/public/otel/v1/traces') {
      traces += raw;
      return res.writeHead(200).end('{}');
    }
    if (req.method === 'POST' && req.url === '/mcp') {
      mcpCalls.push({ headers: req.headers, body });
      if (body?.method === 'tools/list') {
        return sendRpcSse(res, body.id, {
          tools: [
            {
              name: 'public-get_interest_rates',
              description: 'Lãi suất',
              inputSchema: { type: 'object', properties: { type: { type: 'string' } } },
            },
          ],
        });
      }
      if (body?.method === 'tools/call') {
        return sendRpcSse(res, body.id, {
          content: [{ type: 'text', text: JSON.stringify({ savings: [{ term: '12 tháng', online: 5.4 }] }) }],
          isError: false,
        });
      }
      return res.writeHead(404).end();
    }
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      chatCalls.push({ headers: req.headers, body });
      if (holdModel) await holdModel;
      const hasTool = (body?.messages || []).some((m) => m.role === 'tool');
      const base = { id: `resp-${chatCalls.length}`, model: 'ollama/gpt-oss:20b', choices: [{ index: 0 }] };
      if (!hasTool) {
        return sendSse(res, [
          {
            ...base,
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: omitToolId ? undefined : 'call_1',
                      type: 'function',
                      function: { name: 'public-get_interest_rates', arguments: '{"type":"savings"}' },
                    },
                  ],
                },
                finish_reason: null,
              },
            ],
          },
          {
            ...base,
            choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
            usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
          },
        ]);
      }
      return sendSse(res, [
        {
          ...base,
          choices: [{ index: 0, delta: { content: 'Lãi suất 12 tháng online là 5,4%/năm.' }, finish_reason: null }],
        },
        {
          ...base,
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 },
        },
      ]);
    }
    res.writeHead(404).end();
  });

  const port = await freePort();
  agentUrl = `http://127.0.0.1:${port}`;
  agent = spawn(process.execPath, ['agent.js'], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      AGENT_PORT: String(port),
      AGENT_MODEL: 'ollama/gpt-oss:20b',
      AI_GATEWAY_URL: mockGateway.url,
      AI_GATEWAY_API_KEY: 'sk-agent-test-key-123456',
      MCP_SERVERS: 'public,bank',
      RAG_SERVICE_URL: mockGateway.url,
      MCP_TOOLS_CACHE_TTL_MS: '0',
      // Cô lập test: không gọi Lakera/Langfuse/Elastic thật từ biến môi trường của máy dev.
      GUARDRAIL_CONFIG_DIR: path.join(tmpDir, 'guardrail'),
      CONVERSATION_DATA_DIR: path.join(tmpDir, 'conversations'),
      LAKERA_API_KEY: '',
      LAKERA_PROJECT_ID: '',
      LANGFUSE_HOST: mockGateway.url,
      LANGFUSE_PUBLIC_KEY: 'pk-lf-test',
      LANGFUSE_SECRET_KEY: 'sk-lf-test',
      ELASTICSEARCH_URL: '',
      BANK_MCP_TOKEN_SECRET: 'agent-test-secret-1234567890',
      CHAT_MODEL_PREFIX: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await waitReady(`${agentUrl}/healthz`);
});

after(async () => {
  await stopProcess(agent);
  await mockGateway?.close();
  rmSync(tmpDir, { recursive: true, force: true });
});

test('Agent card: trả card A2A 0.3 hợp lệ', async () => {
  for (const p of ['/.well-known/agent.json', '/.well-known/agent-card.json']) {
    const res = await fetch(`${agentUrl}${p}`);
    assert.equal(res.status, 200);
    const card = await res.json();
    assert.match(card.protocolVersion, /^0\.3/);
    assert.equal(card.name, 'Bank Assistant Agent');
    assert.equal(card.capabilities.streaming, true);
    for (const skill of ['banking-assistant', 'knowledge-base', 'document-qa'])
      assert.ok(card.skills.some((s) => s.id === skill));
    assert.ok(card.defaultInputModes.includes('application/pdf'));
  }
});

test('A2A message/send: gọi AI Gateway + MCP Gateway tool rồi trả task completed', async () => {
  chatCalls = [];
  mcpCalls = [];
  const res = await fetch(agentUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-litellm-trace-id': 'a'.repeat(32) },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'rpc-1',
      method: 'message/send',
      params: {
        message: {
          kind: 'message',
          role: 'user',
          messageId: 'm-1',
          contextId: 'ctx-agent-test',
          parts: [{ kind: 'text', text: 'Lãi suất tiết kiệm 12 tháng?' }],
        },
      },
    }),
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.jsonrpc, '2.0');
  assert.equal(data.id, 'rpc-1');
  assert.equal(data.result.kind, 'task');
  assert.equal(data.result.status.state, 'completed');
  assert.equal(data.result.contextId, 'ctx-agent-test');
  assert.match(data.result.status.message.parts[0].text, /5,4/);
  assert.equal(chatCalls.length, 2);
  assert.equal(chatCalls[0].headers.authorization, 'Bearer sk-agent-test-key-123456');
  assert.equal(chatCalls[0].headers['x-litellm-trace-id'], 'a'.repeat(32));
  assert.equal(chatCalls[0].body.tools[0].function.name, 'public-get_interest_rates');
  const toolMsg = chatCalls[1].body.messages.find((m) => m.role === 'tool');
  assert.ok(toolMsg);
  assert.match(toolMsg.content, /"online":5.4/);
  assert.deepEqual(
    mcpCalls.map((c) => c.body.method),
    ['tools/list', 'tools/call']
  );
});

test('A2A: agent đọc chung thiết lập system prompt của toàn hệ thống, đổi là áp dụng ngay', async () => {
  const send = async (contextId) => {
    chatCalls = [];
    const params = {
      message: { role: 'user', messageId: 'm', contextId, parts: [{ kind: 'text', text: 'Lãi suất tiết kiệm?' }] },
    };
    await fetch(agentUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: contextId, method: 'message/send', params }),
    });
    return chatCalls[0].body.messages.map((message) => message.role);
  };
  const file = path.join(tmpDir, 'guardrail', 'system-prompt.json');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, '{"loaded":false}');
  assert.deepEqual(await send('ctx-no-prompt'), ['user']);
  rmSync(file);
  assert.deepEqual(await send('ctx-with-prompt'), ['system', 'user']);
});

test('A2A message/send thiếu text trả JSON-RPC error', async () => {
  const res = await fetch(agentUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 'rpc-bad', method: 'message/send', params: { message: { parts: [] } } }),
  });
  const data = await res.json();
  assert.equal(data.error.code, -32602);
});

test('A2A: model không trả id cho tool call → agent tự sinh id và tool_call_id khớp với assistant.tool_calls', async () => {
  chatCalls = [];
  mcpCalls = [];
  omitToolId = true;
  try {
    const res = await fetch(agentUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'rpc-noid',
        method: 'message/send',
        params: {
          message: { kind: 'message', role: 'user', messageId: 'm-2', parts: [{ kind: 'text', text: 'Lãi suất?' }] },
        },
      }),
    });
    const data = await res.json();
    assert.equal(data.result.status.state, 'completed');
    const msgs = chatCalls[1].body.messages;
    const assistant = msgs.find((m) => m.role === 'assistant' && Array.isArray(m.tool_calls));
    const tool = msgs.find((m) => m.role === 'tool');
    assert.match(assistant.tool_calls[0].id, /^call_/);
    assert.equal(tool.tool_call_id, assistant.tool_calls[0].id);
  } finally {
    omitToolId = false;
  }
});

async function rpc(method, params, headers = {}) {
  const res = await fetch(agentUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: `rpc-${method}`, method, params }),
  });
  return res;
}

test('A2A message/stream: SSE task → status working → artifact-update (append) → completed final', async () => {
  chatCalls = [];
  const res = await rpc('message/stream', {
    message: {
      kind: 'message',
      role: 'user',
      messageId: 'm-s',
      contextId: 'ctx-stream',
      parts: [{ kind: 'text', text: 'Lãi suất 12 tháng?' }],
    },
  });
  assert.match(res.headers.get('content-type'), /text\/event-stream/);
  const events = (await res.text())
    .split('\n\n')
    .filter((b) => b.startsWith('data: '))
    .map((b) => JSON.parse(b.slice(6)).result);
  assert.equal(events[0].kind, 'task');
  assert.equal(events[0].status.state, 'submitted');
  assert.ok(events.some((e) => e.kind === 'status-update' && e.status.state === 'working'));
  const chunks = events.filter((e) => e.kind === 'artifact-update');
  assert.ok(chunks.length >= 2);
  assert.equal(chunks[0].append, false);
  assert.equal(chunks.at(-1).lastChunk, true);
  const text = chunks.map((c) => c.artifact.parts[0].text).join('');
  assert.match(text, /5,4/);
  const final = events.at(-1);
  assert.equal(final.kind, 'status-update');
  assert.equal(final.final, true);
  assert.equal(final.status.state, 'completed');

  // tasks/get trả lại task đã hoàn tất; tasks/cancel trên task đã xong → lỗi rõ ràng.
  const got = await (await rpc('tasks/get', { id: final.taskId })).json();
  assert.equal(got.result.status.state, 'completed');
  assert.match(got.result.artifacts[0].parts[0].text, /5,4/);
  const cancel = await (await rpc('tasks/cancel', { id: final.taskId })).json();
  assert.equal(cancel.error.code, -32002);
  const missing = await (await rpc('tasks/get', { id: 'khong-co' })).json();
  assert.equal(missing.error.code, -32001);
});

test('A2A dùng chung pipeline chatbot: giữ ngữ cảnh theo contextId qua nhiều lượt', async () => {
  chatCalls = [];
  const send = (text) =>
    rpc('message/send', {
      message: {
        kind: 'message',
        role: 'user',
        messageId: `m-${text}`,
        contextId: 'ctx-history',
        parts: [{ kind: 'text', text }],
      },
    });
  await (await send('Lãi suất tiết kiệm?')).json();
  chatCalls = [];
  await (await send('Còn kỳ hạn 6 tháng thì sao?')).json();
  const msgs = chatCalls[0].body.messages;
  assert.equal(msgs[0].role, 'system');
  assert.match(msgs[0].content, /A2A/);
  assert.ok(
    msgs.some((m) => m.role === 'user' && m.content === 'Lãi suất tiết kiệm?'),
    'lịch sử lượt trước có trong ngữ cảnh'
  );
  assert.equal(msgs.at(-1).content, 'Còn kỳ hạn 6 tháng thì sao?');
  assert.equal(chatCalls[0].body.metadata.session_id, 'a2a-ctx-history');
  // The trace keeps the tags of its channel when the turn ends, so agent turns are not counted as chat turns.
  const tagsOf = () => /"langfuse\.trace\.tags","value":(\{.*?\]\}\})/.exec(traces)?.[1];
  for (let i = 0; i < 60 && !tagsOf(); i++) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.match(tagsOf(), /"a2a".*"agent"/);
  assert.doesNotMatch(tagsOf(), /"chat"|"guest"/);
});

const call = (method, params) =>
  fetch(agentUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 'rpc', method, params }),
  });

test('A2A tasks/cancel: the task stays canceled after its turn ends', async () => {
  let release;
  holdModel = new Promise((resolve) => (release = resolve));
  try {
    const stream = await call('message/stream', {
      message: { kind: 'message', role: 'user', messageId: 'm-c', parts: [{ kind: 'text', text: 'Lãi suất?' }] },
    });
    const reader = stream.body.getReader();
    let text = new TextDecoder().decode((await reader.read()).value);
    const taskId = JSON.parse(text.split('\n')[0].slice('data: '.length)).result.id;
    const canceled = await (await call('tasks/cancel', { id: taskId })).json();
    assert.equal(canceled.result.status.state, 'canceled');
    for (let part = await reader.read(); !part.done; part = await reader.read())
      text += new TextDecoder().decode(part.value);
    assert.doesNotMatch(text, /"state":"completed"/);
    const stored = await (await call('tasks/get', { id: taskId })).json();
    assert.equal(stored.result.status.state, 'canceled');
  } finally {
    holdModel = null;
    release();
  }
});

test('A2A: files that cannot be stored or exceed the limit are reported, and the question is still answered', async () => {
  const file = (n) => ({
    kind: 'file',
    file: { name: `tep-${n}.txt`, mimeType: 'text/plain', bytes: Buffer.from(`Ghi chú ${n}`).toString('base64') },
  });
  const res = await call('message/send', {
    message: {
      kind: 'message',
      role: 'user',
      messageId: 'm-f',
      parts: [{ kind: 'text', text: 'Lãi suất tiết kiệm?' }, ...[1, 2, 3, 4].map(file)],
    },
  });
  const { state, message } = (await res.json()).result.status;
  const answer = message.parts[0].text;
  assert.equal(state, 'completed');
  assert.match(answer, /Không nạp được "tep-1\.txt": RAG service trả về 404/);
  assert.match(answer, /Lãi suất 12 tháng/, 'the question itself is still answered');
  assert.match(answer, /Không nạp được "tep-4\.txt": Mỗi tin nhắn chỉ nhận tối đa 3 tệp/);
});

test('DELETE /data chỉ nhận token reset và xoá lịch sử hội thoại của agent', async () => {
  const files = () => readdirSync(path.join(tmpDir, 'conversations'));
  const secret = 'agent-test-secret-1234567890';
  const wipe = (scope) =>
    fetch(`${agentUrl}/data`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${signMcpToken({ customerId: 'console', scope, secret })}` },
    });
  assert.ok(files().length > 0);
  assert.equal((await fetch(`${agentUrl}/data`, { method: 'DELETE' })).status, 401);
  assert.equal((await wipe('bank:rag:write')).status, 401);
  assert.ok(files().length > 0);
  assert.equal((await wipe('bank:admin:reset')).status, 200);
  assert.deepEqual(files(), []);
});
