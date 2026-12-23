import type { UiLanguage } from './language';

export type LakeraSurface = 'chat' | 'poc';

/** A project ID and the masked key. Empty means that the surface uses the Console's. */
type LakeraConnection = { projectId: string; apiKeyMasked: string };
export type LakeraConnections = { default: LakeraConnection } & Record<
  LakeraSurface,
  LakeraConnection & { configured: boolean }
> & {
    /** POC cases that use the Console's connection, also when POC has its own. Chosen in the Console. */
    consoleCases: string[];
  };

/** The settings API is the Console's, for Chat and POC alike. Lakera checks a new project and key before they are saved. */
async function request(path: string, language: UiLanguage, init?: RequestInit): Promise<LakeraConnections> {
  const res = await fetch(`/console/api/lakera${path}?lang=${language}`, {
    cache: 'no-store',
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as LakeraConnections & { error?: string };
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export const fetchLakera = (language: UiLanguage) => request('', language);
export const saveLakera = (surface: LakeraSurface, body: { projectId: string; apiKey: string }, language: UiLanguage) =>
  request(`/${surface}`, language, { method: 'PUT', body: JSON.stringify(body) });

export const LAKERA_TEXT = {
  vi: {
    title: { chat: 'Lakera của Chat', poc: 'Lakera của POC' },
    projectId: 'Project ID',
    apiKey: 'API key',
    save: 'Kiểm tra và lưu',
    saving: 'Đang kiểm tra…',
    missing: 'Chưa có kết nối',
    saved: { chat: 'Đã lưu kết nối Lakera của Chat', poc: 'Đã lưu kết nối Lakera của POC' },
    consoleCases: 'Dùng Lakera của Console:',
  },
  en: {
    title: { chat: 'Lakera of Chat', poc: 'Lakera of POC' },
    projectId: 'Project ID',
    apiKey: 'API key',
    save: 'Check and save',
    saving: 'Checking…',
    missing: 'No connection',
    saved: { chat: 'Lakera connection of Chat saved', poc: 'Lakera connection of POC saved' },
    consoleCases: 'On the Lakera of the Console:',
  },
} as const;
