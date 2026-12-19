// Trích xuất văn bản từ tài liệu người dùng tải lên (RAG ingest).
// - PDF: pdfjs-dist (Mozilla) — xử lý được font CID/ToUnicode nên giữ đúng dấu tiếng Việt; trả theo trang.
// - DOCX: tự giải nén ZIP bằng zlib (không thêm dependency), đọc word/document.xml; có giới hạn chống zip bomb.
// - TXT/MD/CSV/JSON/HTML: giải mã UTF-8 (bỏ BOM), HTML được lược thẻ/script/style.
import { inflateRawSync } from 'node:zlib';
import path from 'node:path';
import { stripInvisibleControls } from './security.js';

export class DocumentError extends Error {
  constructor(message, status = 400, code = 'invalid_document') {
    super(message);
    this.name = 'DocumentError';
    this.status = status;
    this.code = code;
  }
}

export const SUPPORTED_TYPES = {
  pdf: 'PDF',
  docx: 'Word (DOCX)',
  txt: 'Văn bản',
  md: 'Markdown',
  markdown: 'Markdown',
  csv: 'CSV',
  json: 'JSON',
  html: 'HTML',
  htm: 'HTML',
};
const MIME_TO_EXT = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/plain': 'txt',
  'text/markdown': 'md',
  'text/csv': 'csv',
  'application/json': 'json',
  'text/html': 'html',
};
const MAX_DOCX_XML_BYTES = 20 * 1024 * 1024;

export function detectType(filename = '', mimeType = '') {
  const ext = path.extname(String(filename)).slice(1).toLowerCase();
  if (SUPPORTED_TYPES[ext]) return ext === 'markdown' ? 'md' : ext === 'htm' ? 'html' : ext;
  const fromMime = MIME_TO_EXT[String(mimeType).split(';')[0].trim().toLowerCase()];
  return fromMime || null;
}

const decodeUtf8 = (buf) => {
  let s = Buffer.from(buf).toString('utf8');
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  if (s.includes('\u0000'))
    throw new DocumentError('Tệp không phải văn bản UTF-8 hợp lệ (có thể là tệp nhị phân).', 415, 'unsupported_type');
  return s;
};

const safeCodePoint = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
};

const decodeEntities = (s) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeCodePoint(Number(d)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&');

function htmlToText(html) {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\s*\/?>/gi, '\n')
      .replace(/<li[^>]*>/gi, '- ')
      .replace(/<\/t[dh]>/gi, '\t')
      .replace(/<[^>]+>/g, ' ')
  );
}

// ---------- DOCX (ZIP) ----------
function readZipEntry(buf, wanted) {
  // Tìm End Of Central Directory (EOCD) từ cuối file.
  if (!buf || buf.length < 22) throw new DocumentError('Tệp DOCX bị hỏng (không đọc được cấu trúc ZIP).', 422);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new DocumentError('Tệp DOCX bị hỏng (không đọc được cấu trúc ZIP).', 422);
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && off + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const rawSize = buf.readUInt32LE(off + 24);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    off += 46 + nameLen + extraLen + commentLen;
    if (name !== wanted) continue;
    if (rawSize > MAX_DOCX_XML_BYTES) throw new DocumentError('Nội dung DOCX quá lớn.', 413, 'too_large');
    if (localOff + 30 > buf.length) throw new DocumentError('Tệp DOCX bị hỏng (con trỏ ZIP không hợp lệ).', 422);
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const start = localOff + 30 + lNameLen + lExtraLen;
    if (start > buf.length) throw new DocumentError('Tệp DOCX bị hỏng (dữ liệu ZIP không hợp lệ).', 422);
    const data = buf.subarray(start, start + compSize);
    if (method === 0) return data;
    if (method === 8) return inflateRawSync(data, { maxOutputLength: MAX_DOCX_XML_BYTES });
    throw new DocumentError('DOCX dùng kiểu nén không hỗ trợ.', 415, 'unsupported_type');
  }
  return null;
}

function docxToText(buf) {
  const xml = readZipEntry(Buffer.from(buf), 'word/document.xml');
  if (!xml) throw new DocumentError('Không tìm thấy nội dung trong tệp DOCX.', 422);
  const s = xml.toString('utf8');
  return decodeEntities(
    s
      .replace(/<w:tab\/>/g, '\t')
      .replace(/<w:br[^>]*\/>/g, '\n')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<\/w:tc>/g, '\t')
      .replace(/<(?!\/?w:t[\s>])[^>]+>/g, '')
      .replace(/<\/?w:t[^>]*>/g, '')
  );
}

// ---------- PDF ----------
let pdfjsPromise = null;
function loadPdfjs() {
  if (!pdfjsPromise) {
    // pdfjs chỉ cần trích văn bản (không render) → stub API canvas để khỏi cảnh báo thiếu @napi-rs/canvas.
    globalThis.DOMMatrix ??= class DOMMatrix {};
    globalThis.Path2D ??= class Path2D {};
    globalThis.ImageData ??= class ImageData {};
    // pdfjs in cảnh báo "Cannot load @napi-rs/canvas" khi import dù không render — lọc riêng dòng này.
    const origLog = console.log;
    const origWarn = console.warn;
    const quiet =
      (fn) =>
      (...args) => {
        if (typeof args[0] === 'string' && /@napi-rs\/canvas|Cannot polyfill/.test(args[0])) return;
        fn(...args);
      };
    console.log = quiet(origLog);
    console.warn = quiet(origWarn);
    pdfjsPromise = import('pdfjs-dist/legacy/build/pdf.mjs')
      .finally(() => {
        console.log = origLog;
        console.warn = origWarn;
      })
      .catch((err) => {
        pdfjsPromise = null; // allow retry after a transient import failure
        throw err;
      });
  }
  return pdfjsPromise;
}

async function pdfToPages(buf, { maxPages = 100, maxChars = Number.MAX_SAFE_INTEGER, signal } = {}) {
  const pdfjs = await loadPdfjs();
  let doc;
  const task = pdfjs.getDocument({
    data: new Uint8Array(buf),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    doc = await task.promise;
  } catch (err) {
    await task.destroy?.().catch(() => {});
    if (err?.name === 'PasswordException')
      throw new DocumentError('PDF được đặt mật khẩu — vui lòng tải bản không khoá.', 422, 'encrypted');
    throw new DocumentError('Không đọc được tệp PDF (tệp hỏng hoặc không đúng định dạng).', 422);
  }
  try {
    if (doc.numPages > maxPages) {
      throw new DocumentError(
        `PDF có ${doc.numPages} trang — bản demo hỗ trợ tối đa ${maxPages} trang.`,
        413,
        'too_large'
      );
    }
    let title = null;
    try {
      const meta = await doc.getMetadata();
      title =
        typeof meta?.info?.Title === 'string' && meta.info.Title.trim() ? meta.info.Title.trim().slice(0, 160) : null;
    } catch {
      /* PDF không có metadata */
    }
    const pages = [];
    let chars = 0;
    for (let i = 1; i <= doc.numPages; i++) {
      signal?.throwIfAborted();
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      const text = tc.items.map((it) => `${it.str || ''}${it.hasEOL ? '\n' : ''}`).join('');
      chars += text.length;
      if (chars > maxChars) {
        throw new DocumentError(
          `Tài liệu quá dài — bản demo hỗ trợ tối đa ${maxChars.toLocaleString('vi-VN')} ký tự.`,
          413,
          'too_large'
        );
      }
      pages.push({ page: i, text });
      page.cleanup();
    }
    return { pages, title };
  } finally {
    await (task.destroy?.() ?? doc.destroy?.())?.catch?.(() => {});
  }
}

export function normalizeText(s) {
  return stripInvisibleControls(String(s || ''))
    .replace(/\r\n?/g, '\n')
    .replace(/[\t\u00a0 ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * @returns {Promise<{ type: string, pages: { page: number|null, text: string }[], chars: number, title: string|null }>}
 */
export async function extractDocument({
  buffer,
  filename,
  mimeType,
  maxPages = 100,
  maxChars = Number.MAX_SAFE_INTEGER,
  signal,
}) {
  const type = detectType(filename, mimeType);
  if (!type) {
    throw new DocumentError(
      `Định dạng tệp chưa được hỗ trợ. Hỗ trợ: ${[...new Set(Object.values(SUPPORTED_TYPES))].join(', ')}.`,
      415,
      'unsupported_type'
    );
  }
  let pages;
  let title = null;
  if (type === 'pdf') {
    if (Buffer.from(buffer).subarray(0, 5).toString('latin1') !== '%PDF-')
      throw new DocumentError('Tệp không phải PDF hợp lệ.', 415, 'unsupported_type');
    ({ pages, title } = await pdfToPages(buffer, { maxPages, maxChars, signal }));
  } else if (type === 'docx') {
    pages = [{ page: null, text: docxToText(buffer) }];
  } else if (type === 'html') {
    pages = [{ page: null, text: htmlToText(decodeUtf8(buffer)) }];
  } else if (type === 'json') {
    const raw = decodeUtf8(buffer);
    let text = raw;
    try {
      text = JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      /* JSON lỗi cú pháp vẫn đọc như văn bản */
    }
    pages = [{ page: null, text }];
  } else {
    pages = [{ page: null, text: decodeUtf8(buffer) }];
  }
  pages = pages.map((p) => ({ ...p, text: normalizeText(p.text) })).filter((p) => p.text);
  const chars = pages.reduce((n, p) => n + p.text.length, 0);
  if (chars > maxChars) {
    throw new DocumentError(
      `Tài liệu quá dài — bản demo hỗ trợ tối đa ${maxChars.toLocaleString('vi-VN')} ký tự.`,
      413,
      'too_large'
    );
  }
  if (!chars) {
    throw new DocumentError(
      type === 'pdf'
        ? 'PDF không có lớp văn bản (có thể là bản scan ảnh) — chưa hỗ trợ OCR.'
        : 'Tài liệu không có nội dung văn bản.',
      422,
      'empty'
    );
  }
  return { type, pages, chars, title };
}
