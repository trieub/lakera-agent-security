// Chia văn bản thành các đoạn (chunk) cho RAG: ưu tiên ranh giới đoạn văn/câu, có chồng lấn (overlap)
// để câu trả lời không mất ngữ cảnh ở biên. PDF chia theo từng trang để trích dẫn được số trang.

// A passage may only start and end between words. The gateway masks each passage on its own, so half an email address, SSN
// or account number would not match a pattern and would reach the model. Digits that are separated by a space can be one
// number ("9990 0002 01"), so there is no cut between them either.
const BOUNDARIES = [
  /(?=\S)(?<=[.!?…]\s+|\n)/g, // sentence or line
  /(?=\S)(?<=[,;]\s+)/g, // clause
  /(?=\S)(?<=\s)(?!(?<=\d\s+)\d)/g, // word
];
const positions = (text, boundary) => Array.from(text.matchAll(boundary), (match) => match.index);

/** The last good place to end a passage of at most `size` characters. Only a single longer word is cut anywhere. */
function cutPoint(text, size) {
  const head = text.slice(0, size + 1);
  for (const boundary of BOUNDARIES) {
    const at = positions(head, boundary).at(-1);
    if (at >= size / 2) return at;
  }
  return positions(head, BOUNDARIES.at(-1)).at(-1) || size;
}

function splitLong(text, size) {
  // Đoạn văn quá dài → tách theo câu; câu quá dài → tách theo vế câu, rồi theo từ.
  const out = [];
  let cur = '';
  for (let sentence of text.split(BOUNDARIES[0])) {
    if (cur && (cur + sentence).length > size) {
      out.push(cur.trim());
      cur = '';
    }
    while (sentence.length > size) {
      const at = cutPoint(sentence, size);
      out.push(sentence.slice(0, at).trim());
      sentence = sentence.slice(at);
    }
    cur += sentence;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}

/** The end of a passage, repeated at the start of the next one. */
function tail(text, overlap) {
  if (!overlap || text.length <= overlap) return '';
  const from = text.length - overlap;
  for (const boundary of BOUNDARIES) {
    const at = positions(text, boundary).find((index) => index >= from);
    if (at) return text.slice(at).trim();
  }
  return '';
}

/**
 * @param {{ page: number|null, text: string }[]} pages
 * @returns {{ index: number, page: number|null, text: string }[]}
 */
export function chunkPages(pages, { size = 900, overlap = 150, maxChunks = 400 } = {}) {
  const chunks = [];
  for (const { page, text } of pages) {
    const paragraphs = text
      .split(/\n{2,}/)
      .flatMap((p) => (p.length > size ? splitLong(p, size) : [p.trim()]))
      .filter(Boolean);
    let cur = '';
    const flush = () => {
      if (!cur.trim()) return;
      chunks.push({ index: chunks.length, page: page ?? null, text: cur.trim() });
      cur = tail(cur, overlap);
    };
    for (const p of paragraphs) {
      if (cur && (cur + '\n\n' + p).length > size) flush();
      cur = cur ? `${cur}\n\n${p}` : p;
    }
    // Đoạn cuối trang: chỉ đẩy nếu còn nội dung mới (không chỉ là phần overlap).
    if (cur.trim() && (!chunks.length || !chunks[chunks.length - 1].text.endsWith(cur.trim()))) {
      chunks.push({ index: chunks.length, page: page ?? null, text: cur.trim() });
    }
    if (chunks.length > maxChunks) break;
  }
  return chunks.slice(0, maxChunks).map((c, i) => ({ ...c, index: i }));
}

// Chuẩn hoá để so khớp từ khoá tiếng Việt (bỏ dấu, chữ thường) — phần "lexical" của hybrid search.
export const foldText = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
