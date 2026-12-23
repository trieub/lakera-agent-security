import type { UiLanguage } from './language';

export type LakeraSurface = 'chat' | 'poc';

/** A project ID and the masked key. Empty means that the surface uses the Console's. */
type LakeraConnection = { projectId: string; apiKeyMasked: string };
export type LakeraConnections = { default: LakeraConnection } & Record<
  LakeraSurface,
  LakeraConnection & { configured: boolean }
>;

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
export const resetLakera = (surface: LakeraSurface, language: UiLanguage) =>
  request(`/${surface}`, language, { method: 'DELETE' });

export const LAKERA_TEXT = {
  vi: {
    title: { chat: 'Lakera của Chat', poc: 'Lakera của POC' },
    own: 'Dùng riêng',
    shared: 'Theo Console',
    projectId: 'Project ID',
    apiKey: 'API key',
    save: 'Kiểm tra và lưu',
    saving: 'Đang kiểm tra…',
    reset: 'Theo Console',
    saved: { chat: 'Chat dùng kết nối Lakera riêng', poc: 'POC dùng kết nối Lakera riêng' },
    followed: { chat: 'Chat dùng kết nối Lakera của Console', poc: 'POC dùng kết nối Lakera của Console' },
  },
  en: {
    title: { chat: 'Lakera of Chat', poc: 'Lakera of POC' },
    own: 'Own connection',
    shared: 'As in the Console',
    projectId: 'Project ID',
    apiKey: 'API key',
    save: 'Check and save',
    saving: 'Checking…',
    reset: 'Use Console’s',
    saved: { chat: 'Chat uses its own Lakera connection', poc: 'POC uses its own Lakera connection' },
    followed: {
      chat: 'Chat uses the Lakera connection of the Console',
      poc: 'POC uses the Lakera connection of the Console',
    },
  },
} as const;
