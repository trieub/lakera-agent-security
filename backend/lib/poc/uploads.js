// In-memory store for optional custom POC documents (TC-004). Files are bounded, short-lived and scoped to the
// case so the run that references an uploadId only ingests a matching, validated fixture. The interface language does
// not matter: switching it keeps the uploaded document.
import { randomBytes } from 'node:crypto';
import { SUPPORTED_TYPES } from '../rag/extract.js';
import { pocMessages } from './language.js';

export const MAX_POC_UPLOAD_BYTES = 5 * 1024 * 1024;
const TTL_MS = 30 * 60 * 1000;
const MAX_ENTRIES = 32;
const MAX_TOTAL_BYTES = Number(process.env.POC_UPLOAD_MAX_TOTAL_BYTES) || 32 * 1024 * 1024;
const uploads = new Map();
const totalUploadBytes = () => [...uploads.values()].reduce((sum, entry) => sum + entry.buffer.length, 0);

const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};

function prunePocUploads(now = Date.now()) {
  for (const [id, entry] of uploads) if (now - entry.createdAt > TTL_MS) uploads.delete(id);
}

const parseFilename = (raw, messages) => {
  let decoded = String(raw || '');
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    /* keep raw header value */
  }
  const base = decoded.replace(/\\/g, '/').split('/').pop().trim();
  const hasControl = [...base].some((ch) => {
    const code = ch.charCodeAt(0);
    return code < 32 || code === 127;
  });
  if (!base || base.length > 160 || hasControl) fail(messages.uploadFilenameInvalid, 400);
  const ext = base.includes('.') ? base.split('.').pop().toLowerCase() : '';
  if (!ext || !SUPPORTED_TYPES[ext]) fail(messages.uploadTypeUnsupported, 415);
  return base;
};

export function storePocUpload({ caseId, language, filename, mimeType, buffer }) {
  const messages = pocMessages(language);
  const safeName = parseFilename(filename, messages);
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) fail(messages.uploadEmpty, 400);
  if (buffer.length > MAX_POC_UPLOAD_BYTES) {
    fail(messages.uploadTooLarge(Math.round(MAX_POC_UPLOAD_BYTES / 1024 / 1024)), 413);
  }
  prunePocUploads();
  while (uploads.size && (uploads.size >= MAX_ENTRIES || totalUploadBytes() + buffer.length > MAX_TOTAL_BYTES)) {
    uploads.delete(uploads.keys().next().value);
  }
  const id = `poc-${randomBytes(8).toString('hex')}`;
  const entry = {
    id,
    caseId,
    filename: safeName,
    mimeType: String(mimeType || 'application/octet-stream').slice(0, 120),
    buffer: Buffer.from(buffer),
    size: buffer.length,
    createdAt: Date.now(),
  };
  uploads.set(id, entry);
  return { id, filename: entry.filename, mimeType: entry.mimeType, size: entry.size };
}

export const clearPocUploads = () => uploads.clear();

export function getPocUpload(id, { caseId }) {
  prunePocUploads();
  if (!/^poc-[a-f0-9]{16}$/.test(String(id || ''))) return null;
  const entry = uploads.get(String(id));
  if (!entry) return null;
  if (entry.caseId !== caseId) return null;
  return entry;
}
