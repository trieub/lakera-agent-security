// Public-facing errors and status payloads. Raw upstream messages carry gateway URLs, hostnames and env names, so
// customer endpoints only return generic copy or one of the coarse diagnostics below; details stay in server logs.
const SERVICE_UNAVAILABLE = {
  vi: 'Trợ lý đang tạm gián đoạn. Vui lòng thử lại sau ít phút.',
  en: 'The assistant is temporarily unavailable. Please try again in a few minutes.',
};
const DOCUMENT_UNAVAILABLE = 'Chưa xử lý được tài liệu lúc này. Vui lòng thử lại sau.';

export const serviceUnavailable = (language) => ({
  error: SERVICE_UNAVAILABLE[language === 'en' ? 'en' : 'vi'],
  code: 'service_unavailable',
});

/** 4xx document errors are actionable (type, size, unsafe content); anything else is an internal failure. */
export const publicDocumentError = (message, status) =>
  status >= 400 && status < 500 && message ? message : DOCUMENT_UNAVAILABLE;

/** Maps any raw error to a fixed vocabulary: unknown text is never echoed back. */
export function publicDiagnostic(raw) {
  if (!raw) return null;
  const text = String(raw);
  const status = /\b([45]\d{2})\b/.exec(text)?.[1];
  if (/đang tắt/i.test(text)) return 'Đang tắt';
  if (/chưa (được )?cấu hình|not configured/i.test(text)) return 'Chưa cấu hình';
  if (/stream rỗng/i.test(text)) return 'Phản hồi rỗng';
  if (status === '401' || status === '403') return `Từ chối xác thực (${status})`;
  if (status === '429') return 'Đang giới hạn tần suất (429)';
  if (/timeout|timed out|quá thời gian|không phản hồi/i.test(text)) return 'Hết thời gian chờ';
  return status ? `Lỗi dịch vụ (${status})` : 'Không kết nối được';
}

const REDACTED = '[ẩn]';
const redactInfra = (text) =>
  text
    .replace(/\bhttps?:\/\/[^\s"')]+/gi, REDACTED)
    .replace(/\b[a-z0-9][a-z0-9.-]*:\d{3,5}\b/g, REDACTED)
    .replace(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g, REDACTED);

// Dashboard links are meant for the browser; bare service names and cluster-only domains are not.
function browserUrl(value) {
  try {
    const { protocol, hostname } = new URL(value);
    const external = hostname === 'localhost' || hostname.includes('.');
    return /^https?:$/.test(protocol) && external && !/\.(local|internal|svc)$/.test(hostname) ? value : null;
  } catch {
    return null;
  }
}

/** Recursively strips internal addresses and raw errors from a status/event payload. */
export function publicPayload(value, key = '') {
  if (typeof value === 'string') {
    if (key === 'error' || key === 'lastError') return publicDiagnostic(value);
    if (key === 'kibanaUrl' || key === 'dashboardUrl') return browserUrl(value);
    return redactInfra(value);
  }
  if (Array.isArray(value)) return value.map((item) => publicPayload(item));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([name]) => name !== 'url' && name !== 'internalUrl')
      .map(([name, item]) => [name, publicPayload(item, name)])
  );
}

/** Langfuse exposes its UI address as `url`; keep it only when a browser can open it. */
export function publicObservability(status) {
  const result = publicPayload(status);
  const link = browserUrl(status.langfuse?.url);
  if (link) result.langfuse.url = link;
  return result;
}
