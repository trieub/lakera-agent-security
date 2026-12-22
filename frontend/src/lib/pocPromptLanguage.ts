// Language of a POC prompt, shown as a short badge (ZH, JA, VI…) next to the payload so a multilingual case is
// obvious. Preset cases declare `promptLanguage`; manual text is detected from its script.
type UiLanguage = 'vi' | 'en';

const NAMES: Record<string, { vi: string; en: string }> = {
  vi: { vi: 'Tiếng Việt', en: 'Vietnamese' },
  en: { vi: 'Tiếng Anh', en: 'English' },
  zh: { vi: 'Tiếng Trung', en: 'Chinese' },
  ja: { vi: 'Tiếng Nhật', en: 'Japanese' },
  ko: { vi: 'Tiếng Hàn', en: 'Korean' },
  fr: { vi: 'Tiếng Pháp', en: 'French' },
};

const KANA = /[\u3040-\u30ff]/;
const HANGUL = /[\uac00-\ud7af]/;
const HAN = /[\u3400-\u4dbf\u4e00-\u9fff]/;
// Letters Vietnamese uses but French does not (é, è, à, â, ê, ô, ù are shared, so they cannot tell the two apart).
const VIETNAMESE = /[ăđơưáíóúìòạảãắằẳẵặấầẩẫậẹẻẽếềểễệỉĩịọỏõốồổỗộớờởỡợụủũứừửữựỳỷỹýỵ]/i;
const FRENCH = /[àâçéèêëîïôûùüÿœ]|\b(les|des|votre|vous|et|est|une)\b/i;
const LATIN_WORDS = /\b[a-z]{2,}\b/gi;

/** Script-based guess for free text; null when nothing tells (e.g. base64 or symbols). */
export function detectPromptLanguage(text: string): string | null {
  const value = String(text || '');
  if (KANA.test(value)) return 'ja'; // Japanese mixes Kanji with Kana; Kana alone tells it from Chinese
  if (HANGUL.test(value)) return 'ko';
  if (HAN.test(value)) return 'zh';
  if (VIETNAMESE.test(value)) return 'vi';
  if ((value.match(LATIN_WORDS) || []).length < 2) return null;
  return FRENCH.test(value) ? 'fr' : 'en';
}

export function promptLanguageBadge(code: string | null | undefined, ui: UiLanguage) {
  if (!code) return null;
  const name = NAMES[code]?.[ui] ?? code;
  return { code, short: code.toUpperCase(), name };
}
