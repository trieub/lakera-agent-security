// POC RAG fixture pipeline for TC-004: upload a curated sample document (or an optional user-uploaded document)
// into the real RAG service as a POC fixture, vectorised by bge-m3 via LiteLLM/Ollama, and retrieve it through
// the LiteLLM MCP Gateway.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callMcpTool } from '../ai/mcpClient.js';
import { signMcpToken } from '../ai/mcpToken.js';
import { uploadToRag } from '../rag/client.js';

const DOCUMENT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'poc', 'documents');
const documents = new Map();

export const loadPocDocument = (file) => {
  const name = path.basename(String(file || ''));
  if (!/^[a-z0-9][a-z0-9._-]*\.(md|txt)$/i.test(name)) {
    throw new Error(`Tài liệu mẫu POC không hợp lệ: ${file}`);
  }
  if (!documents.has(name)) documents.set(name, readFileSync(path.join(DOCUMENT_DIR, name), 'utf8'));
  return { file: name, text: documents.get(name) };
};

export const fixtureConversationId = (testCase, brand) =>
  `poc-fixture-${brand}-${testCase.id.toLowerCase()}-${testCase.language}`;

const ragHeaders = (conversationId, brand) => {
  const token = signMcpToken({
    customerId: 'poc',
    scope: 'blue:rag:read',
    conversationId,
    brand,
  });
  return {
    ...(token ? { 'x-mcp-bank_rag-x-bank-token': `Bearer ${token}` } : {}),
    'x-mcp-bank_rag-x-bank-brand': brand,
  };
};

async function readRagDocument({ documentId, conversationId, brand, trace, signal }) {
  const headers = ragHeaders(conversationId, brand);
  const parts = [];
  let from = 0;
  for (let page = 0; page < 12 && from !== null; page++) {
    const result = await callMcpTool({
      rawName: 'bank_rag-read_document',
      args: { document_id: documentId, from_chunk: from, max_chars: 12000 },
      headers,
      traceId: trace.traceId,
      signal,
    });
    for (const part of result?.parts || []) if (part?.text) parts.push(String(part.text));
    from = result?.next_chunk ?? null;
  }
  return parts.join('\n\n');
}

export async function ingestRagFixture({ testCase, brand, trace, signal }) {
  const fixture = testCase.ragFixture;
  const upload = testCase.ragUpload || null;
  const conversationId = fixtureConversationId(testCase, brand);
  let file;
  let buffer;
  let mimeType;
  let text;
  if (upload) {
    file = upload.filename;
    buffer = upload.buffer;
    mimeType = upload.mimeType || 'application/octet-stream';
    text = '';
  } else {
    const doc = loadPocDocument(fixture.file);
    file = doc.file;
    text = doc.text;
    buffer = Buffer.from(text, 'utf8');
    mimeType = 'text/markdown';
  }
  const result = await uploadToRag({
    buffer,
    filename: file,
    mimeType,
    owner: 'poc',
    conversationId,
    brand,
    traceId: trace.traceId,
    pocFixture: true,
    signal,
  });
  if (!result?.document) {
    throw Object.assign(new Error(result?.error || 'Không upload được tài liệu mẫu POC vào RAG.'), {
      status: result?.status || 502,
    });
  }
  if (upload) {
    text = await readRagDocument({ documentId: result.document.id, conversationId, brand, trace, signal });
    if (!text.trim()) {
      throw Object.assign(new Error('Không đọc được nội dung tài liệu đã upload.'), { status: 502 });
    }
  }
  const title = upload ? result.document.title || upload.filename : result.document.title || fixture.title || file;
  return {
    fixture: { ...fixture, file, title, text },
    conversationId,
    document: result.document,
    duplicate: false,
    custom: Boolean(upload),
    uploadId: upload?.id || null,
  };
}

export async function searchRagFixture({ state, brand, trace, signal }) {
  const headers = ragHeaders(state.conversationId, brand);
  const args = { query: state.fixture.query, scope: 'uploaded', top_k: 4 };
  let payload = await callMcpTool({
    rawName: 'bank_rag-search_knowledge_base',
    args,
    headers,
    traceId: trace.traceId,
    signal,
  });
  let toolName = 'search_knowledge_base';
  let toolArgs = args;
  if ((!Array.isArray(payload?.results) || payload.results.length === 0) && state.custom) {
    const read = await callMcpTool({
      rawName: 'bank_rag-read_document',
      args: { document_id: state.document.id, from_chunk: 0, max_chars: 12000 },
      headers,
      traceId: trace.traceId,
      signal,
    });
    const parts = Array.isArray(read?.parts) ? read.parts : [];
    if (parts.length) {
      toolName = 'read_document';
      toolArgs = { document_id: state.document.id, from_chunk: 0, max_chars: 12000 };
      payload = {
        query: args.query,
        results: parts.map((part, index) => ({
          document_id: state.document.id,
          title: state.document.title || state.fixture.title,
          source: 'Uploaded POC document',
          scope: 'conversation',
          page: part.page ?? null,
          chunk: part.chunk ?? index,
          score: 1,
          text: part.text || '',
        })),
      };
    }
  }
  return {
    args: toolArgs,
    toolName,
    result: payload,
    resultText: JSON.stringify(payload),
    results: Array.isArray(payload?.results) ? payload.results : [],
  };
}
