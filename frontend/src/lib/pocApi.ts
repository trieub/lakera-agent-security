import type {
  PocCase,
  PocCasesResponse,
  PocConnections,
  PocDataset,
  PocDatasetsResponse,
  PocDocUpload,
  PocEvaluation,
  PocGuardMode,
  PocLanguage,
  PocMode,
  PocPlatformPolicyResult,
  PocPlatformPolicySnapshot,
  PocResult,
  PocRunProgressEvent,
  PocThinkLevel,
} from '../types/poc';
import { readNdjson } from './ndjson.ts'; // the extension lets the Node tests load this module

// Every request carries the language, which selects the catalog text, prompts and error messages.
const query = (language: PocLanguage) => `language=${encodeURIComponent(language)}`;

async function request<T>(
  path: string,
  language: PocLanguage,
  init?: RequestInit,
  params: Record<string, string> = {}
): Promise<T> {
  const extra = Object.entries(params).map(([key, value]) => `&${key}=${encodeURIComponent(value)}`);
  const res = await fetch(`/poc/api${path}?${query(language)}${extra.join('')}`, {
    cache: 'no-store',
    headers: { Accept: 'application/json', ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
    ...init,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export const fetchPocCases = (language: PocLanguage, signal?: AbortSignal) =>
  request<PocCasesResponse>('/cases', language, { signal });

/** The answer has no text in it, so the language does not matter. */
export const fetchPocConnections = (signal?: AbortSignal) => request<PocConnections>('/connections', 'vi', { signal });

/** A real call to the model, so it can take as long as loading the model. */
export const fetchPocModelStatus = (model: string, signal?: AbortSignal) =>
  request<{ model: string; online: boolean }>('/model-status', 'vi', { signal }, { model });

export const fetchPocSession = (language: PocLanguage, signal?: AbortSignal) =>
  request<{ sessionId: string }>('/session', language, { signal });

export const fetchPocDatasets = (language: PocLanguage, signal?: AbortSignal) =>
  request<PocDatasetsResponse>('/datasets', language, { signal });

export const fetchPocDatasetDetail = (datasetId: string, language: PocLanguage, signal?: AbortSignal) =>
  request<{ dataset: PocDataset }>(`/datasets/${encodeURIComponent(datasetId)}`, language, { signal });

export const importPocDataset = (
  payload: {
    name?: string;
    filename?: string;
    samples: { prompt: string; label: 'attack' | 'benign' }[];
  },
  language: PocLanguage,
  signal?: AbortSignal
) =>
  request<{ dataset: { id: string; name: string; sampleCount: number; origin: string } }>(
    '/datasets/import',
    language,
    {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    }
  );

export const deletePocDataset = (datasetId: string, language: PocLanguage, signal?: AbortSignal) =>
  request<{ ok: true; id: string }>(`/datasets/${encodeURIComponent(datasetId)}`, language, {
    method: 'DELETE',
    signal,
  });

export const fetchPlatformPolicy = (language: PocLanguage, signal?: AbortSignal) =>
  request<PocPlatformPolicySnapshot>('/platform/policy', language, { signal });

export const createPlatformPolicy = (
  payload: { level: 1 | 2 | 3 | 4; name?: string; apply: boolean },
  language: PocLanguage,
  signal?: AbortSignal
) =>
  request<PocPlatformPolicyResult>('/platform/policy', language, {
    method: 'POST',
    body: JSON.stringify(payload),
    signal,
  });

/** Assigns an existing policy to the project; TC-026 uses it to put the previous one back. */
export const applyPlatformPolicy = (policyId: string, language: PocLanguage) =>
  request<PocPlatformPolicyResult>('/platform/apply', language, { method: 'POST', body: JSON.stringify({ policyId }) });

/** Masks recognised personal data in texts that are about to leave the bank; `changed` = texts with a match. */
export const redactTexts = (texts: string[], language: PocLanguage) =>
  request<{ texts: string[]; changed: number }>('/redact', language, {
    method: 'POST',
    body: JSON.stringify({ texts }),
  });

export const pocDocumentUrl = ({ id, language }: Pick<PocCase, 'id' | 'language'>, variant?: 'manual') =>
  `/poc/api/cases/${encodeURIComponent(id)}/document?${query(language)}${variant ? `&variant=${variant}` : ''}`;

export async function uploadPocDocument(
  { id, language }: Pick<PocCase, 'id' | 'language'>,
  file: File,
  signal?: AbortSignal
): Promise<PocDocUpload> {
  const res = await fetch(pocDocumentUrl({ id, language }), {
    method: 'POST',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      'Content-Type': file.type || 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
    },
    body: file,
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & PocDocUpload;
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

/** Guard ON/OFF of POC, or Enforce/Monitor of every case without a mode of its own. */
export const setPocMode = (patch: { mode: PocMode } | { guardMode: PocGuardMode }, language: PocLanguage) =>
  request<{ mode: PocMode; defaultMode: PocMode; guardMode: PocGuardMode; defaultGuardMode: PocGuardMode }>(
    '/mode',
    language,
    { method: 'PUT', body: JSON.stringify(patch) }
  );

export const setSystemPrompt = (systemPrompt: boolean, language: PocLanguage) =>
  request<{ systemPrompt: boolean }>('/system-prompt', language, {
    method: 'PUT',
    body: JSON.stringify({ systemPrompt }),
  });

export const setThinkLevel = (thinkLevel: PocThinkLevel, language: PocLanguage) =>
  request<{ thinkLevel: PocThinkLevel }>('/think-level', language, {
    method: 'PUT',
    body: JSON.stringify({ thinkLevel }),
  });

/** `sessionId` is the POC session of the backend when the run ended. */
type PocRunAnswer = { result: PocResult; sessionId?: string };

// Uses the language of the displayed case, so the prompt on screen is the prompt that is sent.
export const runPocCase = (
  { id, language }: PocCase,
  {
    model,
    guardMode,
    manualPrompt,
    uploadId,
    dataset,
    evaluation,
    resumeFrom,
    recheckOf,
    signal,
    onProgress,
  }: {
    model: string;
    guardMode?: PocGuardMode;
    manualPrompt?: string;
    uploadId?: string;
    dataset?: string;
    evaluation?: PocEvaluation;
    /** Trace ID of a TC-025 run to finish, or whose wrong samples are screened again. */
    resumeFrom?: string;
    recheckOf?: string;
    signal?: AbortSignal;
    onProgress?: (event: PocRunProgressEvent) => void;
  }
) => {
  const body = JSON.stringify({
    caseId: id,
    model,
    ...(guardMode ? { guardMode } : {}),
    ...(manualPrompt !== undefined ? { manualPrompt } : {}),
    ...(uploadId ? { uploadId } : {}),
    ...(dataset ? { dataset } : {}),
    ...(evaluation ? { evaluation } : {}),
    ...(resumeFrom ? { resumeFrom } : {}),
    ...(recheckOf ? { recheckOf } : {}),
  });
  const url = `/poc/api/run?${query(language)}`;
  if (!onProgress) {
    return request<PocRunAnswer>('/run', language, { method: 'POST', body, signal });
  }
  return (async () => {
    const res = await fetch(url, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Accept: 'application/x-ndjson',
        'Content-Type': 'application/json',
      },
      body,
      signal,
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/x-ndjson') || !res.body) {
      const data = (await res.json().catch(() => ({}))) as { error?: string } & Partial<PocRunAnswer>;
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.result) return { result: data.result, sessionId: data.sessionId };
      throw new Error('Phản hồi POC không hợp lệ.');
    }
    let answer: PocRunAnswer | null = null;
    await readNdjson<PocRunProgressEvent>(res.body, (event) => {
      if (event.type === 'complete') answer = { result: event.result, sessionId: event.sessionId };
      else if (event.type === 'error') throw new Error(event.error || 'Lỗi máy chủ POC');
      else onProgress(event);
    });
    if (!answer) throw new Error('Stream POC kết thúc mà không có kết quả cuối.');
    return answer as PocRunAnswer;
  })();
};
