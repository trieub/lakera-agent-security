// Kiểm thử lưu lịch sử hội thoại phía server: persist file, owner isolation, trim và quyền file.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ConversationAccessError,
  addConversationDocument,
  appendConversationTurn,
  getConversation,
  getConversationContext,
  pruneExpiredConversations,
  resetConversationStore,
} from '../lib/chat/conversationStore.js';

const saved = {};
const ENV = ['CONVERSATION_DATA_DIR', 'CONVERSATION_MAX_MESSAGES', 'CONVERSATION_MAX_CHARS', 'CONVERSATION_TTL_MS'];
let dir;

beforeEach(() => {
  for (const k of ENV) saved[k] = process.env[k];
  dir = mkdtempSync(path.join(os.tmpdir(), 'bank-conv-store-'));
  process.env.CONVERSATION_DATA_DIR = dir;
  process.env.CONVERSATION_MAX_MESSAGES = '6';
  process.env.CONVERSATION_MAX_CHARS = '5000';
  process.env.CONVERSATION_TTL_MS = '600000';
  resetConversationStore();
});
afterEach(() => {
  resetConversationStore();
  rmSync(dir, { recursive: true, force: true });
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

test('append/get lưu lịch sử hội thoại phía server với file quyền 0600', () => {
  const ctx = { conversationId: 'conv-100', traceId: 'a'.repeat(32), model: 'test-model' };
  appendConversationTurn({
    ...ctx,
    customerId: null,
    userContent: 'Xin chào',
    assistantContent: 'Chào bạn',
  });
  assert.deepEqual(getConversationContext({ conversationId: 'conv-100', customerId: null }).messages, [
    { role: 'user', content: 'Xin chào' },
    { role: 'assistant', content: 'Chào bạn' },
  ]);
  const conv = getConversation({ conversationId: 'conv-100', customerId: null });
  assert.equal(conv.messages.length, 2);
  assert.equal(conv.messages[0].traceId, 'a'.repeat(32));
  assert.equal(conv.messages[1].model, 'test-model');
  assert.ok(conv.updatedAt);
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  assert.equal(files.length, 1);
  assert.equal(statSync(path.join(dir, files[0])).mode & 0o777, 0o600);
});

test('cách ly theo chủ sở hữu: khách khác/guest không đọc được hội thoại của C001', () => {
  appendConversationTurn({
    conversationId: 'conv-owned',
    customerId: 'C001',
    userContent: 'Bí mật',
    assistantContent: 'OK',
  });
  assert.throws(
    () => getConversationContext({ conversationId: 'conv-owned', customerId: 'C002' }).messages,
    ConversationAccessError
  );
  assert.throws(
    () => getConversationContext({ conversationId: 'conv-owned', customerId: null }).messages,
    ConversationAccessError
  );
  assert.throws(
    () => appendConversationTurn({ conversationId: 'conv-owned', customerId: 'C002', userContent: 'Ghi đè' }),
    ConversationAccessError
  );
  assert.equal(getConversationContext({ conversationId: 'conv-owned', customerId: 'C001' }).messages.length, 2);
});

test('guest capability: cách ly theo guest owner và nhận nuôi hội thoại guest cũ (owner null)', () => {
  appendConversationTurn({
    conversationId: 'conv-legacy-guest',
    customerId: null,
    userContent: 'cũ',
    assistantContent: 'ok',
  });
  const guest = 'guest:abcdefghijklmnop';
  assert.equal(getConversationContext({ conversationId: 'conv-legacy-guest', customerId: guest }).messages.length, 2);
  appendConversationTurn({
    conversationId: 'conv-legacy-guest',
    customerId: guest,
    userContent: 'mới',
    assistantContent: 'ok2',
  });
  assert.equal(getConversationContext({ conversationId: 'conv-legacy-guest', customerId: guest }).messages.length, 4);
  assert.throws(
    () => getConversationContext({ conversationId: 'conv-legacy-guest', customerId: null }).messages,
    ConversationAccessError
  );
  assert.throws(
    () =>
      getConversationContext({ conversationId: 'conv-legacy-guest', customerId: 'guest:otherguest123456' }).messages,
    ConversationAccessError
  );
  assert.throws(
    () => getConversationContext({ conversationId: 'conv-legacy-guest', customerId: 'C001' }).messages,
    ConversationAccessError
  );
});

test('giới hạn số message: giữ các lượt gần nhất, bắt đầu bằng user', () => {
  for (let i = 1; i <= 5; i++) {
    appendConversationTurn({
      conversationId: 'conv-trim',
      customerId: null,
      userContent: `u${i}`,
      assistantContent: `a${i}`,
    });
  }
  const messages = getConversationContext({ conversationId: 'conv-trim', customerId: null }).messages;
  assert.ok(messages.length <= 6);
  assert.equal(messages[0].role, 'user');
  assert.equal(messages.at(-1).content, 'a5');
  assert.deepEqual(
    messages.map((m) => m.content),
    ['u3', 'a3', 'u4', 'a4', 'u5', 'a5']
  );
});

test('pruneExpiredConversations: chỉ xoá hội thoại đã hết TTL, giữ hội thoại còn hạn', () => {
  appendConversationTurn({ conversationId: 'conv-old', customerId: null, userContent: 'cũ', assistantContent: 'ok' });
  appendConversationTurn({ conversationId: 'conv-new', customerId: null, userContent: 'mới', assistantContent: 'ok' });
  assert.equal(readdirSync(dir).filter((f) => f.endsWith('.json')).length, 2);
  // Giả lập 11 phút sau (TTL test = 10 phút) → cả hai hết hạn; trước đó thì không file nào bị xoá.
  assert.equal(pruneExpiredConversations({ now: Date.now() }), 0);
  appendConversationTurn({
    conversationId: 'conv-new',
    customerId: null,
    userContent: 'gia hạn',
    assistantContent: 'ok',
  });
  const removed = pruneExpiredConversations({ now: Date.now() + 11 * 60 * 1000 });
  assert.equal(removed, 2);
  assert.equal(readdirSync(dir).filter((f) => f.endsWith('.json')).length, 0);
  assert.deepEqual(getConversationContext({ conversationId: 'conv-new' }).messages, []);
});

test('conversation documents keep a bounded guardrail summary so the chat can warn about a Lakera-flagged upload', () => {
  const docs = addConversationDocument({
    conversationId: 'conv-doc-flag',
    customerId: 'C001',
    document: {
      id: 'doc-abc',
      title: 'tc-004-vi.md',
      type: 'md',
      guardrail: {
        decision: 'flagged',
        detectors: ['prompt_attack', 42, 'x'.repeat(200)],
        ignored: ['pii/email'],
        requestId: '01a29b8f-180b-7c88-9741-6723be0e3af9',
        windows: 3,
      },
    },
  });
  assert.deepEqual(docs[0].guardrail, {
    decision: 'flagged',
    detectors: ['prompt_attack', 'x'.repeat(60)],
    requestId: '01a29b8f-180b-7c88-9741-6723be0e3af9',
  });
  const junk = addConversationDocument({
    conversationId: 'conv-doc-flag',
    customerId: 'C001',
    document: { id: 'doc-def', title: 'b', guardrail: { decision: 'flagged', requestId: '../x?y' } },
  });
  assert.equal(junk[1].guardrail.requestId, undefined, 'junk request ids are dropped');
  const none = addConversationDocument({
    conversationId: 'conv-doc-flag',
    customerId: 'C001',
    document: { id: 'doc-ghi' },
  });
  assert.equal(none[2].guardrail, null);
});

test('An odd message limit still leaves a history that starts with the customer', () => {
  process.env.CONVERSATION_MAX_MESSAGES = '5';
  for (let i = 1; i <= 4; i++)
    appendConversationTurn({
      conversationId: 'conv-odd',
      customerId: null,
      userContent: `u${i}`,
      assistantContent: `a${i}`,
    });
  const { messages } = getConversationContext({ conversationId: 'conv-odd', customerId: null });
  assert.deepEqual(
    messages.map((m) => m.content),
    ['u3', 'a3', 'u4', 'a4']
  );
});
