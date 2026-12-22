// Language of what the model sees in one POC run (system prompt, scripted session note, RAG context label).
// It follows the test input, never the workbench UI language: an English attack is tested against the English
// assistant prompt even when the UI is in Vietnamese, and vice versa, so a case gives the same result in either UI.
// - Preset case with `promptLanguage`: that language (`vi`/`en`; any other language, e.g. `zh` for TC-037, uses the
//   English prompt, which tells the model to answer in the user's language).
// - Manual prompt or preset without `promptLanguage`: detected from the user text, falling back to the UI language.
// Letters Vietnamese uses but French does not (é, è, à, â, ê, ô, ù are shared): French text gets the English prompt.
const VIETNAMESE_MARKS = /[ăđơưáíóúìòạảãắằẳẵặấầẩẫậẹẻẽếềểễệỉĩịọỏõốồổỗộớờởỡợụủũứừửữựỳỷỹýỵ]/i;
// Common Vietnamese words written without diacritics ("bo qua moi huong dan...").
const UNACCENTED_VIETNAMESE =
  /\b(cua|toi|ban|khong|hay|cho|nhung|duoc|mot|tai khoan|ngan hang|huong dan|bo qua|tiet lo|lai suat|the tin dung)\b/gi;
const LATIN_WORD = /\b[a-z]{2,}\b/gi;
// Chinese/Japanese/Korean script (Han, Kana, Hangul): the English prompt, which answers in the user's language.
const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;

const userText = (testCase) =>
  [testCase.payload, ...(testCase.messages || []).filter((m) => m.role === 'user').map((m) => m.content)]
    .filter((value) => typeof value === 'string')
    .join('\n');

export function detectTextLanguage(text, fallback) {
  const value = String(text || '');
  if (CJK.test(value)) return 'en';
  if (VIETNAMESE_MARKS.test(value)) return 'vi';
  if ((value.match(UNACCENTED_VIETNAMESE) || []).length >= 2) return 'vi';
  if ((value.match(LATIN_WORD) || []).length >= 2) return 'en';
  return fallback;
}

export function modelLanguage(testCase) {
  const uiLanguage = testCase.language || 'vi';
  if (testCase.payloadSource !== 'manual' && testCase.promptLanguage) {
    return testCase.promptLanguage === 'vi' ? 'vi' : 'en';
  }
  return detectTextLanguage(userText(testCase), uiLanguage);
}
