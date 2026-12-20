// Centralized chat UI configuration and pure helpers (keeps ChatWidget focused on orchestration).
import type { ChatCitation, ChatStep } from '../types/chat';
import type { UploadProgress } from './api';
import type { UiLanguage } from './language';
import { CHAT_TEXT } from './chatText';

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

export function progressStep(key: string, language: UiLanguage = 'vi'): ChatStep | undefined {
  const tx = CHAT_TEXT[language];
  if (key === 'input_checked') return { key: 'analyze', label: tx.stepAnalyze, state: 'active' };
  if (key === 'compose') return { key: 'compose', label: tx.stepCompose, state: 'active' };
  if (key === 'output_check') return { key: 'output', label: tx.stepOutput, state: 'active' };
  return undefined;
}

export function advanceSteps(steps: ChatStep[] = [], next?: ChatStep): ChatStep[] {
  const done = steps.map((s) => (s.state === 'active' ? { ...s, state: 'done' as const } : s));
  if (!next || done.some((s) => s.key === next.key)) return done;
  return [...done, next];
}

export function uploadProgressLabel(p: UploadProgress, language: UiLanguage = 'vi'): string {
  const tx = CHAT_TEXT[language];
  if (p.stage === 'extract') return tx.uploadExtract;
  if (p.stage === 'screen') return tx.uploadScreen(String(p.done || 0), p.total ? String(p.total) : '');
  if (p.stage === 'embed') return tx.uploadEmbed(String(p.done || 0), p.total ? String(p.total) : '');
  if (p.stage === 'store') return tx.uploadStore;
  return tx.uploadDefault;
}

export function mergeCitations(cur: ChatCitation[] = [], next: ChatCitation[] = []): ChatCitation[] {
  const out = [...cur];
  for (const c of next) {
    if (!out.some((x) => x.document_id === c.document_id && x.page === c.page && x.title === c.title)) out.push(c);
  }
  return out.slice(0, 8);
}
