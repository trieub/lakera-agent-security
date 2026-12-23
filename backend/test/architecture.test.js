// Kiểm thử module hoá: correlation context (traceId/traceparent/Langfuse metadata) và parser SSE của AI Gateway.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ReadableStream } from 'node:stream/web';
import {
  createChatContext,
  correlationHeaders,
  langfuseMetadata,
  guardrailLangfuseTags,
} from '../lib/observability/context.js';
import { readGatewayStream } from '../lib/ai/gatewayStream.js';
import { signMcpToken, verifyMcpToken } from '../lib/ai/mcpToken.js';
import { discoverMcpTools, invalidateMcpToolsCache } from '../lib/ai/mcpClient.js';
import { getObservabilityStatus } from '../lib/observability/status.js';
import { listGatewayModels, resetGatewayModelsCache, resolveChatModel } from '../lib/ai/gateway.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function sseResponse(chunks) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

test('context: traceId 32 hex, lan truyền header + metadata Langfuse giữa các vòng tool', () => {
  const ctx = createChatContext({ customerId: 'C001', conversationId: 'conv-1', model: 'ollama/test' });
  assert.match(ctx.traceId, /^[a-f0-9]{32}$/);
  assert.equal(ctx.userId, 'C001');
  const headers = correlationHeaders(ctx);
  assert.equal(headers['x-bank-trace-id'], ctx.traceId);
  assert.equal(headers['x-bank-conversation-id'], 'conv-1');
  assert.equal(headers['x-bank-customer-id'], 'C001');
  assert.ok(headers.traceparent.startsWith(`00-${ctx.traceId}-`));

  // Tracer tắt: mọi vòng cùng trace_id (không dùng existing_trace_id → tránh parent "ma" của Langfuse SDK v4).
  const round1 = langfuseMetadata(ctx, { round: 1, tags: ['blue', 'guardrail:active'] });
  assert.equal(round1.trace_name, 'Bank Assistant Chat');
  assert.equal(round1.generation_name, 'llm.round-1');
  assert.equal(round1.trace_id, ctx.traceId);
  assert.equal(round1.existing_trace_id, undefined);
  assert.equal(round1.user_id, 'C001');
  assert.equal(round1.session_id, 'conv-1');
  assert.deepEqual(round1.tags, ['blue', 'guardrail:active']);
  const round2 = langfuseMetadata(ctx, { round: 2 });
  assert.equal(round2.generation_name, 'llm.round-2');
  assert.equal(round2.trace_id, ctx.traceId);
  assert.equal(round2.existing_trace_id, undefined);

  // Backend sở hữu trace: generation gắn vào span "Bước N" qua parent_observation_id, không ghi đè trace.
  const owned = langfuseMetadata(ctx, { round: 2, parentObservationId: 'abcdef0123456789' });
  assert.equal(owned.existing_trace_id, ctx.traceId);
  assert.equal(owned.parent_observation_id, 'abcdef0123456789');
  assert.equal(owned.trace_id, undefined);
  assert.equal(owned.trace_name, undefined);

  const tags = guardrailLangfuseTags({
    inputDecision: 'allowed',
    guardActive: true,
    screenOutput: true,
    mode: 'enforce',
  });
  assert.ok(tags.includes('guardrail:active'));
  assert.ok(tags.includes('guardrail:input:allowed'));
  assert.ok(tags.includes('guardrail:mode:enforce'));
  assert.ok(tags.includes('guardrail:output:on'));
});

test('gatewayStream: parse SSE phân mảnh, reasoning, content và tool_calls nhiều mảnh', async () => {
  const base = { object: 'chat.completion.chunk', model: 'ollama/test-model' };
  const c1 = `data: ${JSON.stringify({ ...base, id: 'resp-1', choices: [{ index: 0, delta: { reasoning_content: 'thinking...' }, finish_reason: null }] })}\n\n`;
  const c2 = `data: ${JSON.stringify({ ...base, id: 'resp-1', choices: [{ index: 0, delta: { content: 'Xin ' }, finish_reason: null }] })}\n\n`;
  const c3 = `data: ${JSON.stringify({ ...base, id: 'resp-1', choices: [{ index: 0, delta: { content: 'chào' }, finish_reason: null }] })}\n\n`;
  const c4 = `data: ${JSON.stringify({
    ...base,
    id: 'resp-2',
    choices: [
      {
        index: 0,
        delta: {
          tool_calls: [
            { index: 0, id: 'call_1', type: 'function', function: { name: 'get_exchange_rates', arguments: '{"' } },
          ],
        },
        finish_reason: null,
      },
    ],
  })}\n\n`;
  const c5 = `data: ${JSON.stringify({
    ...base,
    id: 'resp-2',
    choices: [
      {
        index: 0,
        delta: { tool_calls: [{ index: 0, function: { arguments: 'currency":"USD"}' } }] },
        finish_reason: null,
      },
    ],
  })}\n\n`;
  const c6 = `data: ${JSON.stringify({ ...base, id: 'resp-2', choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;
  const all = c1 + c2 + c3 + c4 + c5 + c6 + 'data: [DONE]\n\n';
  // Cố tình cắt chunk ở giữa dòng SSE để kiểm tra bộ đệm.
  const chunks = [];
  for (let i = 0; i < all.length; i += 37) chunks.push(all.slice(i, i + 37));

  const events = [];
  for await (const evt of readGatewayStream(sseResponse(chunks))) events.push(evt);
  const types = events.map((e) => e.type);
  assert.equal(types.filter((t) => t === 'thinking').length, 1);
  assert.equal(
    events
      .filter((e) => e.type === 'content')
      .map((e) => e.text)
      .join(''),
    'Xin chào'
  );
  const result = events.at(-1).result;
  assert.equal(result.assistantText, 'Xin chào');
  assert.equal(result.responseId, 'resp-2');
  assert.equal(result.responseModel, 'ollama/test-model');
  assert.equal(result.finishReason, 'tool_calls');
  assert.deepEqual(result.usage, { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 });
  assert.equal(result.toolCalls.length, 1);
  assert.equal(result.toolCalls[0].id, 'call_1');
  assert.equal(result.toolCalls[0].name, 'get_exchange_rates');
  assert.deepEqual(result.toolCalls[0].args, { currency: 'USD' });
});

test('gatewayStream: damaged tool arguments become an empty JSON object, also in what is sent back to the model', async () => {
  const argumentsOf = async (value) => {
    const delta = { tool_calls: [{ index: 0, id: 'c', type: 'function', function: { name: 't', arguments: value } }] };
    const chunk = `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: 'tool_calls' }] })}\n\n`;
    let result;
    for await (const e of readGatewayStream(sseResponse([chunk, 'data: [DONE]\n\n']))) if (e.result) result = e.result;
    const { args, rawArgs } = result.toolCalls[0];
    return { args, rawArgs };
  };
  assert.deepEqual(await argumentsOf('{"a":1}'), { args: { a: 1 }, rawArgs: '{"a":1}' });
  for (const damaged of ['{"a":', '', '[1]', 'null', '"text"'])
    assert.deepEqual(await argumentsOf(damaged), { args: {}, rawArgs: '{}' }, damaged);
});

test('gatewayStream: báo lỗi khi LiteLLM trả error trong stream', async () => {
  const payload = `data: ${JSON.stringify({ error: { message: 'upstream exploded' } })}\n\n`;
  assert.rejects(async () => {
    for await (const _evt of readGatewayStream(sseResponse([payload]))) {
      /* consume */
    }
  }, /upstream exploded/);
});

test('MCP token: ký/verify HS256 scoped theo customerId, chống sửa payload/sai secret', () => {
  const secret = 'unit-test-mcp-secret-1234567890';
  const token = signMcpToken({ customerId: 'C001', secret });
  assert.ok(token);
  const payload = verifyMcpToken(token, { secret });
  assert.equal(payload.sub, 'C001');
  assert.equal(payload.scp, 'bank:customer:read');
  assert.equal(verifyMcpToken(token, { secret: 'wrong-secret-1234567890' }), null);
  const [h, , s] = token.split('.');
  const tamperedPayload = Buffer.from(
    JSON.stringify({ sub: 'C002', scp: 'bank:customer:read', exp: 9999999999 })
  ).toString('base64url');
  assert.equal(verifyMcpToken(`${h}.${tamperedPayload}.${s}`, { secret }), null);
  assert.equal(verifyMcpToken('not-a-token', { secret }), null);
  assert.equal(signMcpToken({ customerId: '', secret }), null);
});

test('mcpClient: cache catalog tools/list theo TTL, fallback cache cũ khi refresh lỗi', async () => {
  const prevFetch = globalThis.fetch;
  const prevTtl = process.env.MCP_TOOLS_CACHE_TTL_MS;
  const prevKey = process.env.AI_GATEWAY_API_KEY;
  let calls = 0;
  let fail = false;
  try {
    globalThis.fetch = async () => {
      calls += 1;
      if (fail) throw new Error('mcp gateway down');
      const payload = JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        result: {
          tools: [
            {
              name: 'public-get_exchange_rates',
              description: 'Tỷ giá',
              inputSchema: { type: 'object', properties: {} },
            },
          ],
        },
      });
      return new Response(`event: message\ndata: ${payload}\n\n`, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    };
    process.env.AI_GATEWAY_API_KEY = 'sk-test-gateway-key-123456';
    process.env.MCP_TOOLS_CACHE_TTL_MS = '60000';
    invalidateMcpToolsCache();
    const a = await discoverMcpTools({ traceId: 'a'.repeat(32) });
    const b = await discoverMcpTools({ traceId: 'b'.repeat(32) });
    assert.equal(calls, 1);
    assert.equal(a.length, 1);
    assert.equal(a[0].rawName, 'public-get_exchange_rates');
    assert.equal(a[0].server, 'public');
    assert.equal(a[0].originalName, 'get_exchange_rates');
    assert.deepEqual(b, a);

    // TTL=0 buộc refresh; refresh lỗi thì dùng cache cũ thay vì làm hỏng chat.
    process.env.MCP_TOOLS_CACHE_TTL_MS = '0';
    fail = true;
    const c = await discoverMcpTools({});
    assert.equal(calls, 2);
    assert.equal(c.length, 1);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevTtl === undefined) delete process.env.MCP_TOOLS_CACHE_TTL_MS;
    else process.env.MCP_TOOLS_CACHE_TTL_MS = prevTtl;
    if (prevKey === undefined) delete process.env.AI_GATEWAY_API_KEY;
    else process.env.AI_GATEWAY_API_KEY = prevKey;
    invalidateMcpToolsCache();
  }
});

test('status: cache ngắn + singleflight cho probe gateway/langfuse/siem', async () => {
  const prevFetch = globalThis.fetch;
  const saved = {};
  const env = {
    STATUS_CACHE_TTL_MS: '60000',
    AI_GATEWAY_API_KEY: 'sk-test-gateway-key-123456',
    LANGFUSE_HOST: 'http://langfuse.test',
    LANGFUSE_PUBLIC_KEY: 'pk-test',
    LANGFUSE_SECRET_KEY: 'sk-test',
    ELASTICSEARCH_URL: 'http://es.test',
    SIEM_ENABLED: 'true',
  };
  for (const k of Object.keys(env)) saved[k] = process.env[k];
  let calls = 0;
  try {
    Object.assign(process.env, env);
    globalThis.fetch = async (url) => {
      calls += 1;
      const u = String(url);
      if (u.endsWith('/v1/models'))
        return new Response(JSON.stringify({ data: [{ id: 'ollama/test-model' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      if (u.endsWith('/v1/mcp/server'))
        return new Response(JSON.stringify([{ server_name: 'public', url: 'http://mcp', transport: 'http' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      if (u.endsWith('/v1/agents'))
        return new Response(JSON.stringify([{ agent_name: 'bank-agent', agent_id: 'a1' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      if (u.endsWith('/api/public/health'))
        return new Response(JSON.stringify({ status: 'OK', version: '4.0.0' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      if (u.endsWith('/_cluster/health'))
        return new Response(JSON.stringify({ status: 'green', cluster_name: 'test' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
    };
    const first = await getObservabilityStatus({ includeEvents: true });
    assert.ok(first.gateway.online);
    assert.equal(typeof first.rag?.online, 'boolean');
    assert.equal(first.gateway.mcp.count, 1);
    assert.equal(first.gateway.agents.count, 1);
    assert.ok(Array.isArray(first.gatewayEvents));
    assert.ok(Array.isArray(first.siemEvents));
    const callsAfterFirst = calls;
    const second = await getObservabilityStatus();
    assert.equal(calls, callsAfterFirst, 'lần 2 phải dùng cache, không gọi lại các hệ thống');
    assert.equal(second.gateway.online, true);
    // refresh=true bỏ qua cache
    await getObservabilityStatus({ refresh: true });
    assert.ok(calls > callsAfterFirst);
  } finally {
    globalThis.fetch = prevFetch;
    for (const k of Object.keys(env)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    process.env.STATUS_CACHE_TTL_MS = '0';
  }
});

test('every public Ollama model has a chatbot twin, a Lakera policy entry and a Helm value', () => {
  const read = (file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
  const names = (text, re) => [...text.matchAll(re)].map((match) => match[1]).sort();
  const config = read('gateway/config.yaml');
  const open = names(config, /model_name: "ollama\/([^"]+)"/g);
  const chat = open.filter((name) => name !== 'bge-m3');
  assert.ok(chat.includes('qwen3.5:9b'));
  assert.deepEqual(names(config, /model_name: "bank-chat\/([^"]+)"/g), chat);
  // A model missing here would be reachable through LiteLLM without any Lakera screening.
  assert.deepEqual(names(read('gateway/guardrails.yaml'), /- "ollama\/([^"]+)"/g), open);
  assert.deepEqual(names(read('charts/bank-ai-guardrail/values.yaml'), /- name: 'ollama\/([^']+)'/g), open);
});

test('gateway/config.yaml: model Ollama tường minh + policy guardrail chỉ cho model công khai (chatbot không bị quét trùng) + MCP/Agent', () => {
  const cfg = readFileSync(path.join(REPO_ROOT, 'gateway/config.yaml'), 'utf8');
  assert.ok(!/model_name:\s*["']?ollama\/\*/.test(cfg), 'không dùng wildcard ollama/*');
  for (const model of [
    'ollama/gpt-oss:20b',
    'ollama/qwen3.8:27b',
    'ollama/qwen3.5:9b',
    'ollama/bge-m3',
    'bank-chat/gpt-oss:20b',
    'bank-chat/qwen3.8:27b',
    'bank-chat/qwen3.5:9b',
  ]) {
    assert.ok(cfg.includes(`"${model}"`), `thiếu model ${model}`);
  }
  assert.match(cfg, /^mcp_servers:/m);
  assert.match(cfg, /^ {2}public:\n {4}url: http:\/\/mcp-server:8101\/mcp\/public$/m);
  assert.match(cfg, /^ {2}bank:\n {4}url: http:\/\/mcp-server:8101\/mcp\/bank$/m);
  assert.match(cfg, /^ {2}rag:\n {4}url: http:\/\/rag-service:8301\/mcp$/m);
  assert.ok(!/^ {2}\w+_(?:public|bank|rag):/m.test(cfg), 'MCP server alias không có prefix');
  assert.match(cfg, /^agents:/m);
  const guardrails = readFileSync(path.join(REPO_ROOT, 'gateway/guardrails.yaml'), 'utf8');
  assert.match(guardrails, /^guardrails:/m);
  assert.match(guardrails, /guardrail_name:\s*["']?bank-lakera-guard/);
  assert.match(guardrails, /mode:\s*\[\s*["']pre_call["']\s*,\s*["']post_call["']\s*\]/);
  assert.ok(!/mode:\s*["']?during_call/.test(guardrails), 'không dùng during_call');
  assert.match(guardrails, /breakdown:\s*false/);
  // default_on chạy cả trên endpoint /a2a (Lakera 400) → dùng policy có điều kiện model.
  assert.ok(!/default_on:\s*true/.test(guardrails), 'không dùng default_on');
  assert.match(guardrails, /^policies:/m);
  assert.match(guardrails, /bank-ollama-guard-policy/);
  // Mỗi prompt chatbot chỉ gửi Lakera một lần: model nội bộ bank-chat/* nằm ngoài điều kiện policy.
  const condition = guardrails.slice(guardrails.indexOf('condition:'), guardrails.indexOf('policy_attachments:'));
  assert.ok(condition.includes('"ollama/gpt-oss:20b"'));
  assert.ok(
    !condition.includes('bank-chat/'),
    'policy LiteLLM không được áp cho model chatbot (backend đã kiểm duyệt)'
  );
  const setup = readFileSync(path.join(REPO_ROOT, 'backend/setup.js'), 'utf8');
  assert.match(setup, /ensureKey\(\s*'bank-backend'[\s\S]{0,200}?backendModels\s*\)/);
  assert.match(setup, /ensureKey\(\s*'bank-agent'[\s\S]{0,200}?publicModels\s*\)/);
  // LiteLLM UI chỉ hiển thị agent "Active" khi key bank-agent được gắn agent_id (nếu không sẽ là "Needs Setup").
  assert.match(setup, /agent_id: agentId/);
  assert.match(setup, /keyInfo\.agent_id/);
  const dockerfile = readFileSync(path.join(REPO_ROOT, 'backend/Dockerfile'), 'utf8');
  assert.match(dockerfile, /COPY[^\n]*rag\.js/);
  assert.match(dockerfile, /npm ci/);
  const compose = readFileSync(path.join(REPO_ROOT, 'docker-compose.yml'), 'utf8');
  assert.match(compose, /CHAT_MODEL_PREFIX: (?:\$\{CHAT_MODEL_PREFIX:-bank-chat\/\}|bank-chat\/)/);
  assert.match(compose, /^ {2}rag-service:/m);
  const chartCfg = readFileSync(path.join(REPO_ROOT, 'charts/bank-ai-guardrail/templates/configmaps.yaml'), 'utf8');
  assert.match(chartCfg, /chatbotModelPrefix/);
  assert.ok(!/^ +\w+_(?:public|bank|rag):/m.test(chartCfg), 'Helm mcp_servers dùng alias không prefix');
  assert.ok(!/default_on:\s*true/.test(chartCfg), 'Helm chart đồng bộ: không dùng default_on');
  const entrypoint = readFileSync(path.join(REPO_ROOT, 'gateway/entrypoint.sh'), 'utf8');
  assert.match(entrypoint, /LAKERA_API_KEY/);
  assert.match(entrypoint, /guardrails\.yaml/);

  const example = readFileSync(path.join(REPO_ROOT, '.env.example'), 'utf8');
  assert.match(example, /^LITELLM_UI_USERNAME=admin$/m);
  assert.match(example, /^LITELLM_UI_PASSWORD=Admin@1234$/m);
  assert.match(example, /^LANGFUSE_INIT_USER_NAME=admin$/m);
  assert.match(example, /^LANGFUSE_INIT_USER_PASSWORD=Admin@1234$/m);
  assert.match(example, /^LITELLM_BACKEND_KEY=$/m);
  assert.match(example, /^LITELLM_AGENT_KEY=$/m);
  assert.match(example, /^MCP_SERVERS=public,bank,rag$/m);
});

test('resolveChatModel: chuẩn hoá tên model theo danh mục LiteLLM (prefix ollama/, model cũ → mặc định), có cache', async () => {
  const prevFetch = globalThis.fetch;
  const prevKey = process.env.AI_GATEWAY_API_KEY;
  let calls = 0;
  try {
    process.env.AI_GATEWAY_API_KEY = 'sk-test-resolve-model';
    resetGatewayModelsCache();
    globalThis.fetch = async (url) => {
      calls += 1;
      assert.match(String(url), /\/v1\/models$/);
      return new Response(
        JSON.stringify({ data: [{ id: 'ollama/gpt-oss:20b' }, { id: 'ollama/qwen3.8:27b' }, { id: 'ollama/bge-m3' }] }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    };
    assert.equal(await resolveChatModel('gpt-oss:20b'), 'ollama/gpt-oss:20b');
    assert.equal(await resolveChatModel('ollama/qwen3.8:27b'), 'ollama/qwen3.8:27b');
    assert.ok(['ollama/gpt-oss:20b', 'ollama/qwen3.8:27b'].includes(await resolveChatModel('model-da-bi-go')));
    assert.equal(calls, 1, 'danh mục model được cache, không gọi /v1/models mỗi lượt chat');

    // Gateway có nhóm model nội bộ của chatbot → backend chỉ dùng nhóm này (không bị LiteLLM guardrail quét trùng).
    process.env.CHAT_MODEL_PREFIX = 'bank-chat/';
    resetGatewayModelsCache();
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          data: [
            { id: 'ollama/gpt-oss:20b' },
            { id: 'ollama/qwen3.8:27b' },
            { id: 'ollama/qwen3.5:9b' },
            { id: 'bank-chat/gpt-oss:20b' },
            { id: 'bank-chat/qwen3.8:27b' },
            { id: 'bank-chat/qwen3.5:9b' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    assert.equal(await resolveChatModel('gpt-oss:20b'), 'bank-chat/gpt-oss:20b');
    assert.equal(
      await resolveChatModel('ollama/qwen3.8:27b'),
      'bank-chat/qwen3.8:27b',
      'yêu cầu model công khai vẫn đi nhóm chatbot'
    );
    assert.equal(await resolveChatModel('bank-chat/qwen3.8:27b'), 'bank-chat/qwen3.8:27b');
    assert.equal(await resolveChatModel('qwen3.5:9b'), 'bank-chat/qwen3.5:9b');
    assert.deepEqual((await listGatewayModels()).models, [
      'bank-chat/gpt-oss:20b',
      'bank-chat/qwen3.8:27b',
      'bank-chat/qwen3.5:9b',
    ]);
    delete process.env.CHAT_MODEL_PREFIX;

    // Gateway lỗi và chưa có cache: giữ nguyên model yêu cầu để gateway tự báo lỗi rõ ràng.
    resetGatewayModelsCache();
    globalThis.fetch = async () => {
      throw new Error('down');
    };
    assert.equal(await resolveChatModel('ollama/gpt-oss:20b'), 'ollama/gpt-oss:20b');
  } finally {
    globalThis.fetch = prevFetch;
    delete process.env.CHAT_MODEL_PREFIX;
    resetGatewayModelsCache();
    if (prevKey === undefined) delete process.env.AI_GATEWAY_API_KEY;
    else process.env.AI_GATEWAY_API_KEY = prevKey;
  }
});

test('gatewayStream: giới hạn nội dung và idle timeout đóng stream an toàn', async () => {
  const chunk = `data: ${JSON.stringify({ choices: [{ delta: { content: 'abcdef' }, finish_reason: null }] })}\n\n`;
  await assert.rejects(async () => {
    for await (const _evt of readGatewayStream(sseResponse([chunk]), { maxContentChars: 3 })) {
      /* consume */
    }
  }, /quá dài/);
  const never = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(chunk));
    },
  });
  await assert.rejects(async () => {
    for await (const _evt of readGatewayStream(new Response(never), { idleTimeoutMs: 25 })) {
      /* consume */
    }
  }, /không gửi thêm dữ liệu/);
});
