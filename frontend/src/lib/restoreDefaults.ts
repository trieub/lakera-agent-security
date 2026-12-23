import type { UiLanguage } from './language';

type ResetText = {
  action: string;
  confirm: string;
  partial: (parts: string) => string;
  parts: Record<string, string>;
};

export const RESET_TEXT: Record<UiLanguage, ResetText> = {
  vi: {
    action: 'Xóa dữ liệu và khôi phục mặc định',
    confirm:
      'Xóa toàn bộ và đưa hệ thống về trạng thái ban đầu?\n\n• Cấu hình Lakera và model đã lưu, gồm cả API key nhập ở Console\n• Nhật ký, lịch sử chat, phiên đăng nhập, tài liệu đã tải lên\n• Kết quả POC, bộ dữ liệu đã nhập, cài đặt POC và ngôn ngữ\n\nGiữ nguyên thương hiệu và giao diện sáng/tối đang chọn. Không thể hoàn tác.',
    partial: (parts: string) => `Chưa xóa được: ${parts}. Các phần còn lại đã sạch; hãy kiểm tra dịch vụ rồi thử lại.`,
    parts: {
      settings: 'cài đặt',
      model: 'địa chỉ Ollama',
      events: 'nhật ký',
      conversations: 'lịch sử chat',
      poc: 'dữ liệu POC',
      caches: 'bộ nhớ đệm',
      documents: 'tài liệu đã tải lên (RAG)',
      agent: 'lịch sử của agent A2A',
    },
  },
  en: {
    action: 'Delete data and restore defaults',
    confirm:
      'Delete everything and return the system to its initial state?\n\n• Saved Lakera and model settings, including API keys entered in the Console\n• Logs, chat history, sign-in sessions and uploaded documents\n• POC results, imported datasets, POC settings and language\n\nThe selected brand and light/dark theme are kept. This cannot be undone.',
    partial: (parts: string) => `Could not clear: ${parts}. Everything else is clean; check the service and try again.`,
    parts: {
      settings: 'settings',
      model: 'Ollama address',
      events: 'logs',
      conversations: 'chat history',
      poc: 'POC data',
      caches: 'caches',
      documents: 'uploaded documents (RAG)',
      agent: 'A2A agent history',
    },
  },
};

/**
 * "Restore defaults" for Chat and POC (the Console has its own copy): clears the server through the Console API, then
 * the browser, and reloads. The caller asks for confirmation first. Throws a message for the user when a part is left.
 */
export async function restoreDefaults(language: UiLanguage): Promise<void> {
  const text = RESET_TEXT[language];
  const res = await fetch(`/console/api/reset?lang=${language}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirm: 'RESET' }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; failed?: string[]; error?: string };
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  if (data.ok !== true) {
    throw new Error(text.partial((data.failed ?? []).map((part) => text.parts[part] ?? part).join(', ')));
  }
  // boot.js wipes the browser data on the next load; the localStorage write tells other open tabs.
  sessionStorage.setItem('guardlab-reset', '1');
  localStorage.setItem('guardlab-reset', String(Date.now()));
  window.location.reload();
}
