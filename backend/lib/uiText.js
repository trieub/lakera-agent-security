// Small shared helper for bilingual admin-facing messages (POC + Guardrail Console).
export const normalizeLanguage = (value) => (value === 'en' ? 'en' : 'vi');

export const uiText = (language, vi, en) => (normalizeLanguage(language) === 'en' ? en : vi);
