import type {
  PocCase,
  PocCasesResponse,
  PocDataset,
  PocDatasetsResponse,
  PocDocUpload,
  PocGuardMode,
  PocLanguage,
  PocMode,
  PocPlatformPolicyResult,
  PocPlatformPolicySnapshot,
  PocResult,
  PocRunProgressEvent,
} from '../types/poc';

// Every request carries the language, which selects the catalog text, prompts and error messages.
const query = (language: PocLanguage) => `language=${encodeURIComponent(language)}`;

async function request<T>(path: string, language: PocLanguage, init?: RequestInit): Promise<T> {
  const res = await fetch(`/poc/api${path}?${query(language)}`, {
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

export const setPocMode = (mode: PocMode, language: PocLanguage) =>
  request<{ mode: PocMode }>('/mode', language, { method: 'PUT', body: JSON.stringify({ mode }) });

export const setSystemPrompt = (systemPrompt: boolean, language: PocLanguage) =>
  request<{ systemPrompt: boolean }>('/system-prompt', language, {
    method: 'PUT',
    body: JSON.stringify({ systemPrompt }),
  });

// Uses the language of the displayed case, so the prompt on screen is the prompt that is sent.
export const runPocCase = (
  { id, language }: PocCase,
  {
    includeModel,
    model,
    guardMode,
    manualPrompt,
    uploadId,
    dataset,
    signal,
    onProgress,
  }: {
    includeModel: boolean;
    model: string;
    guardMode?: PocGuardMode;
    manualPrompt?: string;
    uploadId?: string;
    dataset?: string;
    signal?: AbortSignal;
    onProgress?: (event: PocRunProgressEvent) => void;
  }
) => {
  const body = JSON.stringify({
    caseId: id,
    includeModel,
    model,
    ...(guardMode ? { guardMode } : {}),
    ...(manualPrompt !== undefined ? { manualPrompt } : {}),
    ...(uploadId ? { uploadId } : {}),
    ...(dataset ? { dataset } : {}),
  });
  const url = `/poc/api/run?${query(language)}`;
  if (!onProgress) {
    return request<{ result: PocResult }>('/run', language, { method: 'POST', body, signal }).then((data) => data);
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
      const data = (await res.json().catch(() => ({}))) as { error?: string; result?: PocResult };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.result) return { result: data.result };
      throw new Error('Phản hồi POC không hợp lệ.');
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalResult: PocResult | null = null;
    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let event: PocRunProgressEvent;
      try {
        event = JSON.parse(trimmed) as PocRunProgressEvent;
      } catch {
        return;
      }
      if (event.type === 'complete') {
        finalResult = event.result;
      } else if (event.type === 'error') {
        throw new Error(event.error || 'Lỗi máy chủ POC');
      } else {
        onProgress(event);
      }
    };
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) handleLine(line);
      }
      const tail = (buffer + decoder.decode()).trim();
      if (tail) handleLine(tail);
    } catch (err) {
      await reader.cancel().catch(() => undefined);
      throw err;
    } finally {
      reader.releaseLock();
    }
    if (!finalResult) throw new Error('Stream POC kết thúc mà không có kết quả cuối.');
    return { result: finalResult };
  })();
};

/** Admin action shared with the Console: clears server-side data and settings, then lists any part it could not. */
export async function restoreDefaults(language: PocLanguage): Promise<{ ok: boolean; failed: string[] }> {
  const res = await fetch(`/console/api/reset?lang=${language}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirm: 'RESET' }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; failed?: string[]; error?: string };
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return { ok: data.ok === true, failed: data.failed ?? [] };
}
