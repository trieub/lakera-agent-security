// Embedding giả lập có tính ngữ nghĩa thô cho test: băm từ (đã bỏ dấu) vào 64 chiều.
import { foldText } from '../../lib/rag/chunk.js';

export function fakeEmbedding(text) {
  const v = new Array(64).fill(0);
  for (const w of foldText(text)
    .split(' ')
    .filter((x) => x.length > 1)) {
    let h = 0;
    for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    v[h % 64] += 1;
  }
  return v;
}
