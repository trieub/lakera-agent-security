// Chia văn bản thành các đoạn (chunk) cho RAG: ưu tiên ranh giới đoạn văn/câu, có chồng lấn (overlap)
// để câu trả lời không mất ngữ cảnh ở biên. PDF chia theo từng trang để trích dẫn được số trang.

function splitLong(text, size) {
  // Đoạn văn quá dài → tách theo câu, cuối cùng mới cắt cứng.
  const sentences = text.match(/[^.!?…\n]+[.!?…]*\s*|\n+/g) || [text];
  const out = [];
  let cur = '';
  for (const s of sentences) {
    if ((cur + s).length > size && cur) {
      out.push(cur.trim());
      cur = '';
    }
    if (s.length > size) {
      for (let i = 0; i < s.length; i += size) out.push(s.slice(i, i + size).trim());
    } else cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}

function tail(text, overlap) {
  if (!overlap || text.length <= overlap) return '';
  const t = text.slice(-overlap);
  const cut = t.search(/[.!?…\n]\s/);
  return (cut >= 0 ? t.slice(cut + 1) : t).trim();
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
