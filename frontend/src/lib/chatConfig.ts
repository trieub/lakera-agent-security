// Centralized chat UI configuration and pure helpers (keeps ChatWidget focused on orchestration).
import type { ChatCitation, ChatStep } from '../types/chat';
import type { UploadProgress } from './api';

export const STORAGE_KEYS = {
  session: 'bank-demo-session',
  conversation: 'bank-demo-conversation',
  teaser: 'bank-demo-teaser-seen',
  guest: 'bank-demo-guest',
  guardMode: 'bank-demo-guard-mode',
} as const;

export const MAX_INPUT_CHARS = 4000;
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const UPLOAD_ACCEPT =
  '.pdf,.docx,.txt,.md,.markdown,.csv,.json,.html,.htm,application/pdf,' +
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document,' +
  'text/plain,text/markdown,text/csv,application/json,text/html';

// Backend progress milestones mapped to user-visible processing steps.
export const PROGRESS_STEPS: Record<string, ChatStep> = {
  input_checked: { key: 'analyze', label: 'Phân tích câu hỏi', state: 'active' },
  compose: { key: 'compose', label: 'Soạn câu trả lời', state: 'active' },
  output_check: { key: 'output', label: 'Kiểm tra an toàn câu trả lời', state: 'active' },
};

export function advanceSteps(steps: ChatStep[] = [], next?: ChatStep): ChatStep[] {
  const done = steps.map((s) => (s.state === 'active' ? { ...s, state: 'done' as const } : s));
  if (!next || done.some((s) => s.key === next.key)) return done;
  return [...done, next];
}

export function uploadProgressLabel(p: UploadProgress): string {
  if (p.stage === 'extract') return 'Đang đọc tài liệu…';
  if (p.stage === 'screen') return `Đang kiểm duyệt an toàn${p.total ? ` (${p.done || 0}/${p.total})` : ''}…`;
  if (p.stage === 'embed') return `Đang tạo embedding${p.total ? ` (${p.done || 0}/${p.total})` : ''}…`;
  if (p.stage === 'store') return 'Đang lưu tài liệu…';
  return 'Đang xử lý tài liệu…';
}

export function mergeCitations(cur: ChatCitation[] = [], next: ChatCitation[] = []): ChatCitation[] {
  const out = [...cur];
  for (const c of next) {
    if (!out.some((x) => x.document_id === c.document_id && x.page === c.page && x.title === c.title)) out.push(c);
  }
  return out.slice(0, 8);
}
