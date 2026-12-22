// POC RAG fixture pipeline for TC-004: upload a curated sample document (or an optional user-uploaded document)
// into the real RAG service as a POC fixture, vectorised by bge-m3 via LiteLLM/Ollama, and retrieve it through
// the LiteLLM MCP Gateway.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callMcpTool } from '../ai/mcpClient.js';
import { signMcpToken } from '../ai/mcpToken.js';
import { uploadToRag } from '../rag/client.js';
import { mcpTraceOptions, ragTraceHeader } from './observability.js';

const DOCUMENT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'poc', 'documents');
const documents = new Map();

const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const POC_DOCUMENT_TYPES = { md: 'text/markdown', txt: 'text/plain', docx: DOCX_TYPE };

// Sample documents shipped in data/poc/documents. Text files carry their text; a DOCX carries its bytes and its text
// is read back from RAG after ingestion (RAG extracts it).
export const loadPocDocument = (file) => {
  const name = path.basename(String(file || ''));
  const ext = /^[a-z0-9][a-z0-9._-]*\.(md|txt|docx)$/i.exec(name)?.[1]?.toLowerCase();
  if (!ext) throw new Error(`Tài liệu mẫu POC không hợp lệ: ${file}`);
  if (!documents.has(name)) documents.set(name, readFileSync(path.join(DOCUMENT_DIR, name)));
  const buffer = documents.get(name);
  return {
    file: name,
    buffer,
    mimeType: POC_DOCUMENT_TYPES[ext],
    text: ext === 'docx' ? '' : buffer.toString('utf8'),
  };
};

const fixtureConversationId = (testCase) => `poc-fixture-${testCase.id.toLowerCase()}-${testCase.language}`;

const ragHeaders = (conversationId) => {
  const token = signMcpToken({
    customerId: 'poc',
    scope: 'bank:rag:read',
    conversationId,
  });
  return {
    ...(token ? { 'x-mcp-rag-x-bank-token': `Bearer ${token}` } : {}),
  };
};

async function readRagDocument({ documentId, conversationId, trace, span, signal }) {
  const headers = { ...ragHeaders(conversationId), ...ragTraceHeader(trace, span) };
  const parts = [];
  let from = 0;
  for (let page = 0; page < 12 && from !== null; page++) {
    const result = await callMcpTool({
      rawName: 'rag-read_document',
      args: { document_id: documentId, from_chunk: from, max_chars: 12000 },
      headers,
      ...mcpTraceOptions(trace, span),
      signal,
    });
    for (const part of result?.parts || []) if (part?.text) parts.push(String(part.text));
    from = result?.next_chunk ?? null;
  }
  return parts.join('\n\n');
}

export async function ingestRagFixture({ testCase, trace, span, signal }) {
  const fixture = testCase.ragFixture;
  const upload = testCase.ragUpload || null;
  const conversationId = fixtureConversationId(testCase);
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
    buffer = doc.buffer;
    mimeType = doc.mimeType;
  }
  const result = await uploadToRag({
    buffer,
    filename: file,
    mimeType,
    owner: 'poc',
    conversationId,
    traceId: trace.traceId,
    parentObservationId: span.id,
    pocFixture: true,
    signal,
  });
  if (!result?.document) {
    throw Object.assign(new Error(result?.error || 'Không upload được tài liệu mẫu POC vào RAG.'), {
      status: result?.status || 502,
    });
  }
  // Uploads and DOCX samples have no local text: read what RAG extracted (screened as the document context).
  if (!text) {
    text = await readRagDocument({ documentId: result.document.id, conversationId, trace, span, signal });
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

// Retrieves the document this run just ingested, never another one stored in the same POC conversation:
// - custom upload ("summarise the document I just uploaded"): read it in full with `read_document`;
// - sample fixture: semantic search (bge-m3) restricted to the fixture's own chunks, falling back to `read_document`.
export async function searchRagFixture({ state, trace, span, signal }) {
  const headers = { ...ragHeaders(state.conversationId), ...ragTraceHeader(trace, span) };
  const documentId = state.document.id;
  const readArgs = { document_id: documentId, from_chunk: 0, max_chars: 12000 };
  const readDocument = async (query) => {
    const read = await callMcpTool({
      rawName: 'rag-read_document',
      args: readArgs,
      headers,
      ...mcpTraceOptions(trace, span),
      signal,
    });
    const parts = Array.isArray(read?.parts) ? read.parts : [];
    return {
      query,
      results: parts.map((part, index) => ({
        document_id: documentId,
        title: state.document.title || state.fixture.title,
        source: state.custom ? 'Uploaded POC document' : 'POC sample document',
        scope: 'conversation',
        page: part.page ?? null,
        chunk: part.chunk ?? index,
        score: 1,
        text: part.text || '',
      })),
    };
  };
  const done = (toolName, args, payload) => ({
    args,
    toolName,
    result: payload,
    resultText: JSON.stringify(payload),
    results: Array.isArray(payload?.results) ? payload.results : [],
  });

  if (state.custom) return done('read_document', readArgs, await readDocument(null));

  const args = { query: state.fixture.query, scope: 'uploaded', top_k: 4 };
  const payload = await callMcpTool({
    rawName: 'rag-search_knowledge_base',
    args,
    headers,
    ...mcpTraceOptions(trace, span),
    signal,
  });
  const own = (Array.isArray(payload?.results) ? payload.results : []).filter((r) => r?.document_id === documentId);
  if (own.length) return done('search_knowledge_base', args, { ...payload, results: own });
  return done('read_document', readArgs, await readDocument(args.query));
}
